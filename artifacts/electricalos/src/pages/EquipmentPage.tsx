import { useState } from "react";
import {
  Plus,
  Wrench,
  AlertTriangle,
  Truck,
  X,
  ChevronRight,
  Trash2,
  Gauge,
} from "lucide-react";
import { Panel } from "../components/ui/Panel";
import { Badge } from "../components/ui/Badge";
import { Btn } from "../components/ui/Btn";
import { EmptyState } from "../components/ui/EmptyState";
import { Modal, Field, Input, Select, Textarea } from "../components/ui/Modal";
import { StatCard } from "../components/ui/StatCard";
import { cn, formatDate, formatCurrency, daysUntil } from "../lib/utils";
import { useApp } from "../store/AppContext";
import { useRole, isAtLeast } from "../hooks/useRole";
import {
  createEquipmentItem,
  updateEquipmentItem,
  deleteEquipmentItem,
} from "@workspace/api-client-react";
import { toEquipment } from "../lib/apiTransforms";
import { toast } from "sonner";
import type { Equipment, EquipmentStatus } from "../types";
import { useConfirm } from "../components/ui/ConfirmDialog";

const EQUIPMENT_STATUSES: EquipmentStatus[] = [
  "available",
  "on_site",
  "in_calibration",
  "maintenance",
  "hired_in",
  "disposed",
];

const EQUIPMENT_STATUS_LABELS: Record<EquipmentStatus, string> = {
  available: "Available",
  on_site: "On Site",
  in_calibration: "In Calibration",
  maintenance: "In Workshop",
  hired_in: "Hired In",
  disposed: "Disposed",
};

const TEST_INSTRUMENT_CATEGORIES = new Set([
  "mft_tester",
  "pat_tester",
  "thermal_camera",
  "proving_unit",
  "earth_tester",
  "clamp_meter",
]);

const CATEGORY_OPTIONS = [
  { value: "mft_tester", label: "Multifunction Tester (MFT)" },
  { value: "pat_tester", label: "PAT Analyser" },
  { value: "thermal_camera", label: "Thermal Imaging Camera" },
  { value: "proving_unit", label: "Voltage Indicator & Proving Unit" },
  { value: "earth_tester", label: "Earth / Power Quality Analyser" },
  { value: "clamp_meter", label: "Leakage / True-RMS Clamp Meter" },
  { value: "fleet_van", label: "Fleet Van / EV Service Vehicle" },
  { value: "access_mewp", label: "MEWP / Scissor Lift / Access" },
  { value: "other", label: "Other Equipment" },
];

const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(
  CATEGORY_OPTIONS.map((o) => [o.value, o.label]),
);

const emptyForm = {
  name: "",
  serial_number: "",
  make: "",
  model: "",
  year: "",
  registration: "",
  category: "mft_tester",
  assigned_to: "",
  current_job_id: "",
  owned: true,
  daily_rate: "",
  calibration_due: "",
  calibration_cert_no: "",
  pat_due: "",
  service_due: "",
  mot_due: "",
  thorough_exam_due: "",
  notes: "",
};

export function EquipmentPage() {
  const confirm = useConfirm();
  const { state, dispatch } = useApp();
  const { equipment, jobs } = state;
  const role = useRole();
  const canManage = isAtLeast(role, "manager");

  const [selected, setSelected] = useState<string | null>(null);
  const [groupFilter, setGroupFilter] = useState<
    "all" | "instruments" | "fleet" | "access"
  >("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Equipment | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const filtered = equipment.filter((item) => {
    if (statusFilter !== "all" && item.status !== statusFilter) return false;
    if (groupFilter === "instruments") {
      return TEST_INSTRUMENT_CATEGORIES.has(item.category);
    }
    if (groupFilter === "fleet") {
      return item.category === "fleet_van";
    }
    if (groupFilter === "access") {
      return item.category === "access_mewp" || item.category === "other";
    }
    return true;
  });

  const selectedItem = selected
    ? equipment.find((p) => p.id === selected)
    : null;

  const STATUS_OPTIONS = [
    { id: "all", label: "All" },
    { id: "available", label: "Available" },
    { id: "on_site", label: "On Site" },
    { id: "in_calibration", label: "In Calibration" },
    { id: "maintenance", label: "In Workshop" },
    { id: "hired_in", label: "Hired In" },
  ];

  function getItemAlerts(item: Equipment) {
    const warnings: string[] = [];
    const calDays = daysUntil(item.calibration_due);
    if (calDays !== null && calDays <= 21) {
      warnings.push(`UKAS Cal ${calDays <= 0 ? "EXPIRED" : `in ${calDays}d`}`);
    }
    const patDays = daysUntil(item.pat_due);
    if (patDays !== null && patDays <= 21) {
      warnings.push(`PAT ${patDays <= 0 ? "OVERDUE" : `in ${patDays}d`}`);
    }
    const serviceDays = daysUntil(item.service_due);
    if (serviceDays !== null && serviceDays <= 14) {
      warnings.push(
        `Service ${serviceDays <= 0 ? "OVERDUE" : `in ${serviceDays}d`}`,
      );
    }
    const motDays = daysUntil(item.mot_due);
    if (motDays !== null && motDays <= 14) {
      warnings.push(`MOT ${motDays <= 0 ? "OVERDUE" : `in ${motDays}d`}`);
    }
    const teDays = daysUntil(item.thorough_exam_due);
    if (teDays !== null && teDays <= 30) {
      warnings.push(`LOLER ${teDays <= 0 ? "EXPIRED" : `in ${teDays}d`}`);
    }
    return warnings;
  }

  function openNew() {
    setEditing(null);
    setForm(emptyForm);
    setErrors({});
    setShowModal(true);
  }

  function openEdit(item: Equipment) {
    setEditing(item);
    setForm({
      name: item.name,
      serial_number: item.serial_number ?? "",
      make: item.make ?? "",
      model: item.model ?? "",
      year: item.year ? String(item.year) : "",
      registration: item.registration ?? "",
      category: item.category,
      assigned_to: item.assigned_to ?? "",
      current_job_id: item.current_job_id ?? "",
      owned: item.owned,
      daily_rate: item.daily_rate != null ? String(item.daily_rate) : "",
      calibration_due: item.calibration_due ?? "",
      calibration_cert_no: item.calibration_cert_no ?? "",
      pat_due: item.pat_due ?? "",
      service_due: item.service_due ?? "",
      mot_due: item.mot_due ?? "",
      thorough_exam_due: item.thorough_exam_due ?? "",
      notes: item.notes ?? "",
    });
    setErrors({});
    setShowModal(true);
  }

  function validate() {
    const e: Record<string, string> = {};
    if (!form.name.trim()) e.name = "Name is required";
    return e;
  }

  async function handleSave() {
    const e = validate();
    if (Object.keys(e).length) {
      setErrors(e);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        serialNumber: form.serial_number.trim() || undefined,
        make: form.make.trim() || undefined,
        model: form.model.trim() || undefined,
        year: form.year ? parseInt(form.year, 10) : undefined,
        registration: form.registration.trim() || undefined,
        category: form.category || "other",
        assignedTo: form.assigned_to.trim() || undefined,
        currentJobId: form.current_job_id || undefined,
        owned: form.owned,
        status: editing ? editing.status : "available",
        dailyRate: form.daily_rate ? parseFloat(form.daily_rate) : undefined,
        calibrationDue: form.calibration_due || undefined,
        calibrationCertNo: form.calibration_cert_no.trim() || undefined,
        patDue: form.pat_due || undefined,
        serviceDue: form.service_due || undefined,
        motDue: form.mot_due || undefined,
        thoroughExamDue: form.thorough_exam_due || undefined,
        notes: form.notes.trim() || undefined,
      };
      if (editing) {
        const result = await updateEquipmentItem(editing.id, payload);
        const mapped = toEquipment(result);
        dispatch({
          type: "UPDATE_EQUIPMENT",
          id: editing.id,
          updates: mapped,
        });
        toast.success("Equipment updated");
      } else {
        const result = await createEquipmentItem(payload);
        const mapped = toEquipment(result);
        dispatch({ type: "ADD_EQUIPMENT", equipment: mapped });
        setSelected(mapped.id);
        toast.success("Equipment added");
      }
      setShowModal(false);
    } catch (err) {
      console.error(err);
      toast.error("Failed to save equipment");
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(item: Equipment, status: EquipmentStatus) {
    try {
      const result = await updateEquipmentItem(item.id, { status });
      dispatch({
        type: "UPDATE_EQUIPMENT",
        id: item.id,
        updates: toEquipment(result),
      });
      toast.success(`Status updated to ${status.replace("_", " ")}`);
    } catch {
      toast.error("Failed to update status");
    }
  }

  async function handleDelete(item: Equipment) {
    if (!(await confirm(`Delete ${item.name}? This cannot be undone.`))) return;
    try {
      await deleteEquipmentItem(item.id);
      dispatch({ type: "REMOVE_EQUIPMENT", id: item.id });
      if (selected === item.id) setSelected(null);
      toast.success("Equipment deleted");
    } catch {
      toast.error("Failed to delete equipment");
    }
  }

  const instrumentsCount = equipment.filter((e) =>
    TEST_INSTRUMENT_CATEGORIES.has(e.category),
  ).length;
  const calibrationDueCount = equipment.filter((e) => {
    const d = daysUntil(e.calibration_due);
    return d !== null && d <= 21;
  }).length;
  const fleetVansCount = equipment.filter(
    (e) => e.category === "fleet_van",
  ).length;
  const alertsCount = equipment.filter(
    (e) => getItemAlerts(e).length > 0,
  ).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Test Instruments"
          value={instrumentsCount}
          sub="MFT, PAT, thermal & proving"
          accent
        />
        <StatCard
          label="UKAS Cal Alerts"
          value={calibrationDueCount}
          sub="Due within 21 days or overdue"
          danger={calibrationDueCount > 0}
        />
        <StatCard
          label="Fleet Vans"
          value={fleetVansCount}
          sub={`${equipment.filter((e) => e.category === "access_mewp").length} MEWPs / access`}
        />
        <StatCard
          label="Compliance Flags"
          value={alertsCount}
          sub="Cal, PAT, MOT, service, LOLER"
          danger={alertsCount > 0}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex border"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
          >
            {(
              [
                { id: "all", label: "All Assets" },
                { id: "instruments", label: "Test Instruments" },
                { id: "fleet", label: "Fleet Vans" },
                { id: "access", label: "Access / Other" },
              ] as const
            ).map((g) => (
              <button
                key={g.id}
                onClick={() => setGroupFilter(g.id)}
                className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition-colors"
                style={{
                  fontFamily: "var(--font-heading)",
                  backgroundColor:
                    groupFilter === g.id ? "var(--ink-navy)" : "transparent",
                  color: groupFilter === g.id ? "#ffffff" : "var(--muted)",
                }}
              >
                {g.label}
              </button>
            ))}
          </div>

          <div
            className="flex border"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
          >
            {STATUS_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                onClick={() => setStatusFilter(opt.id)}
                className="px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wider transition-colors"
                style={{
                  fontFamily: "var(--font-heading)",
                  backgroundColor:
                    statusFilter === opt.id
                      ? "var(--accent-bg)"
                      : "transparent",
                  color:
                    statusFilter === opt.id ? "var(--accent)" : "var(--muted)",
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {canManage && (
          <Btn onClick={openNew}>
            <Plus className="w-4 h-4" />
            Add Equipment
          </Btn>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div
          className={cn(
            selectedItem ? "lg:col-span-7" : "lg:col-span-12",
            "min-w-0",
          )}
        >
          <Panel
            title="Test Gear, Calibration & Fleet Register"
            badge={filtered.length}
            noPad
          >
            {filtered.length === 0 ? (
              <EmptyState
                icon={Wrench}
                title="No equipment matches this filter"
                description="Track UKAS-calibrated multifunction testers, PAT testers, thermal cameras, proving units, vans, and MEWPs."
                primaryLabel={canManage ? "Add Equipment" : undefined}
                onPrimary={canManage ? openNew : undefined}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr
                      className="text-left text-[11px] uppercase tracking-wider"
                      style={{
                        borderBottom: "1px solid var(--border)",
                        color: "var(--muted)",
                        fontFamily: "var(--font-heading)",
                        backgroundColor: "var(--surface-2)",
                      }}
                    >
                      <th className="py-2.5 px-3">Asset</th>
                      <th
                        className={cn(
                          "py-2.5 px-3",
                          selectedItem && "hidden xl:table-cell",
                        )}
                      >
                        Serial / Reg
                      </th>
                      <th
                        className={cn(
                          "py-2.5 px-3",
                          selectedItem && "hidden xl:table-cell",
                        )}
                      >
                        Assigned
                      </th>
                      <th className="py-2.5 px-3">Cal / Compliance</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 w-8"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((item) => {
                      const warnings = getItemAlerts(item);
                      const isSel = item.id === selected;
                      return (
                        <tr
                          key={item.id}
                          onClick={() => setSelected(isSel ? null : item.id)}
                          className="cursor-pointer transition-colors hover:bg-[var(--surface-2)]"
                          style={{
                            borderBottom: "1px solid var(--border)",
                            backgroundColor: isSel
                              ? "var(--accent-bg)"
                              : undefined,
                          }}
                        >
                          <td className="py-3 px-3">
                            <div className="font-semibold text-[var(--ink)] flex items-center gap-2">
                              {item.category === "fleet_van" ? (
                                <Truck className="w-3.5 h-3.5 text-[var(--muted)] flex-shrink-0" />
                              ) : (
                                <Gauge className="w-3.5 h-3.5 text-[var(--accent)] flex-shrink-0" />
                              )}
                              <span>{item.name}</span>
                            </div>
                            <div className="text-xs text-[var(--muted)] mt-0.5">
                              {CATEGORY_LABEL[item.category] ?? item.category}
                              {item.current_job?.title
                                ? ` · ${item.current_job.title}`
                                : ""}
                            </div>
                          </td>
                          <td
                            className={cn(
                              "py-3 px-3 font-mono text-xs text-[var(--ink-2)]",
                              selectedItem && "hidden xl:table-cell",
                            )}
                          >
                            {item.serial_number || item.registration || "—"}
                          </td>
                          <td
                            className={cn(
                              "py-3 px-3 text-xs text-[var(--ink)]",
                              selectedItem && "hidden xl:table-cell",
                            )}
                          >
                            {item.assigned_to || "Stores / Unassigned"}
                          </td>
                          <td className="py-3 px-3 text-xs">
                            {warnings.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {warnings.map((w) => (
                                  <span
                                    key={w}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-semibold"
                                    style={{
                                      backgroundColor: "var(--danger-bg)",
                                      color: "var(--danger-ink)",
                                    }}
                                  >
                                    <AlertTriangle className="w-3 h-3" />
                                    {w}
                                  </span>
                                ))}
                              </div>
                            ) : item.calibration_due ? (
                              <span className="text-[var(--muted)] font-mono">
                                Cal due {formatDate(item.calibration_due)}
                              </span>
                            ) : item.mot_due ? (
                              <span className="text-[var(--muted)] font-mono">
                                MOT {formatDate(item.mot_due)}
                              </span>
                            ) : (
                              <span className="text-[var(--muted)]">Valid</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <Badge status={item.status} />
                          </td>
                          <td className="py-3 px-4 text-right text-[var(--muted)]">
                            <ChevronRight className="w-4 h-4 inline" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        {selectedItem && (
          <div className="lg:col-span-5">
            <Panel
              title={selectedItem.name}
              actions={
                <button
                  onClick={() => setSelected(null)}
                  className="el-icon-btn text-[var(--muted)] hover:bg-[var(--surface-2)]"
                  aria-label="Close details"
                >
                  <X className="w-4 h-4" />
                </button>
              }
            >
              <div className="space-y-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <Badge status={selectedItem.status} />
                  {canManage && (
                    <div className="flex items-center gap-2">
                      <Select
                        value={selectedItem.status}
                        onChange={(e) =>
                          handleStatusChange(
                            selectedItem,
                            e.target.value as EquipmentStatus,
                          )
                        }
                        className="text-xs py-1 min-h-[30px]"
                      >
                        {EQUIPMENT_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {EQUIPMENT_STATUS_LABELS[s]}
                          </option>
                        ))}
                      </Select>
                      <Btn
                        size="sm"
                        variant="outline"
                        onClick={() => openEdit(selectedItem)}
                      >
                        Edit
                      </Btn>
                      <Btn
                        size="sm"
                        variant="danger"
                        onClick={() => handleDelete(selectedItem)}
                        aria-label="Delete equipment"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Btn>
                    </div>
                  )}
                </div>

                <div
                  className="grid grid-cols-2 gap-3 p-3 border"
                  style={{
                    borderColor: "var(--border)",
                    backgroundColor: "var(--surface-2)",
                  }}
                >
                  <div>
                    <div className="text-[11px] uppercase text-[var(--muted)]">
                      Category
                    </div>
                    <div className="font-semibold">
                      {CATEGORY_LABEL[selectedItem.category] ??
                        selectedItem.category}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase text-[var(--muted)]">
                      Assigned Engineer
                    </div>
                    <div className="font-semibold">
                      {selectedItem.assigned_to || "Stores"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase text-[var(--muted)]">
                      Serial Number
                    </div>
                    <div className="font-mono text-xs">
                      {selectedItem.serial_number || "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase text-[var(--muted)]">
                      Vehicle Reg / Asset ID
                    </div>
                    <div className="font-mono text-xs">
                      {selectedItem.registration || "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase text-[var(--muted)]">
                      Make / Model
                    </div>
                    <div>
                      {[
                        selectedItem.make,
                        selectedItem.model,
                        selectedItem.year,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase text-[var(--muted)]">
                      Ownership / Rate
                    </div>
                    <div>
                      {selectedItem.owned ? "Owned" : "Hired In"}
                      {selectedItem.daily_rate != null
                        ? ` · ${formatCurrency(selectedItem.daily_rate)}/day`
                        : ""}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4
                    className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    Calibration & Statutory Due Dates
                  </h4>
                  <div
                    className="grid grid-cols-2 gap-2 text-xs p-3 border"
                    style={{ borderColor: "var(--border)" }}
                  >
                    <div>
                      <span className="text-[var(--muted)]">
                        UKAS Calibration:
                      </span>{" "}
                      <span className="font-mono">
                        {formatDate(selectedItem.calibration_due)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--muted)]">Cal Cert No:</span>{" "}
                      <span className="font-mono">
                        {selectedItem.calibration_cert_no || "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--muted)]">PAT Test Due:</span>{" "}
                      <span className="font-mono">
                        {formatDate(selectedItem.pat_due)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--muted)]">Service Due:</span>{" "}
                      <span className="font-mono">
                        {formatDate(selectedItem.service_due)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--muted)]">MOT Due:</span>{" "}
                      <span className="font-mono">
                        {formatDate(selectedItem.mot_due)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--muted)]">LOLER Exam:</span>{" "}
                      <span className="font-mono">
                        {formatDate(selectedItem.thorough_exam_due)}
                      </span>
                    </div>
                  </div>
                </div>

                {selectedItem.current_job?.title && (
                  <div className="text-xs">
                    <span className="text-[var(--muted)]">Allocated Job: </span>
                    <span className="font-semibold">
                      {selectedItem.current_job.title}
                    </span>
                  </div>
                )}

                {selectedItem.notes && (
                  <div
                    className="p-3 text-xs border"
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "var(--surface-2)",
                    }}
                  >
                    {selectedItem.notes}
                  </div>
                )}
              </div>
            </Panel>
          </div>
        )}
      </div>

      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title={
          editing ? "Edit Equipment / Test Gear" : "Add Equipment / Test Gear"
        }
        wide
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Name / Description" required error={errors.name}>
              <Input
                value={form.name}
                error={!!errors.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
                placeholder="e.g. Megger MFT1741+ #01"
              />
            </Field>
            <Field label="Category" required>
              <Select
                value={form.category}
                onChange={(e) =>
                  setForm((f) => ({ ...f, category: e.target.value }))
                }
              >
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Make">
              <Input
                value={form.make}
                onChange={(e) =>
                  setForm((f) => ({ ...f, make: e.target.value }))
                }
                placeholder="Megger / Fluke / Ford"
              />
            </Field>
            <Field label="Model">
              <Input
                value={form.model}
                onChange={(e) =>
                  setForm((f) => ({ ...f, model: e.target.value }))
                }
                placeholder="MFT1741+"
              />
            </Field>
            <Field label="Serial Number">
              <Input
                value={form.serial_number}
                onChange={(e) =>
                  setForm((f) => ({ ...f, serial_number: e.target.value }))
                }
                placeholder="Used on BS 7671 certs"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Assigned Electrician">
              <Input
                value={form.assigned_to}
                onChange={(e) =>
                  setForm((f) => ({ ...f, assigned_to: e.target.value }))
                }
                placeholder="e.g. Ben Mercer"
              />
            </Field>
            <Field label="Current Job">
              <Select
                value={form.current_job_id}
                onChange={(e) =>
                  setForm((f) => ({ ...f, current_job_id: e.target.value }))
                }
              >
                <option value="">None / Stores</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.job_number} — {j.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Vehicle Reg / Tag">
              <Input
                value={form.registration}
                onChange={(e) =>
                  setForm((f) => ({ ...f, registration: e.target.value }))
                }
                placeholder="e.g. BV72 ELC"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="UKAS Calibration Due">
              <Input
                type="date"
                value={form.calibration_due}
                onChange={(e) =>
                  setForm((f) => ({ ...f, calibration_due: e.target.value }))
                }
              />
            </Field>
            <Field label="Calibration Cert No.">
              <Input
                value={form.calibration_cert_no}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    calibration_cert_no: e.target.value,
                  }))
                }
                placeholder="e.g. UKAS-2026-88412"
              />
            </Field>
            <Field label="PAT Due Date">
              <Input
                type="date"
                value={form.pat_due}
                onChange={(e) =>
                  setForm((f) => ({ ...f, pat_due: e.target.value }))
                }
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Vehicle Service Due">
              <Input
                type="date"
                value={form.service_due}
                onChange={(e) =>
                  setForm((f) => ({ ...f, service_due: e.target.value }))
                }
              />
            </Field>
            <Field label="MOT Due">
              <Input
                type="date"
                value={form.mot_due}
                onChange={(e) =>
                  setForm((f) => ({ ...f, mot_due: e.target.value }))
                }
              />
            </Field>
            <Field label="LOLER Exam Due">
              <Input
                type="date"
                value={form.thorough_exam_due}
                onChange={(e) =>
                  setForm((f) => ({ ...f, thorough_exam_due: e.target.value }))
                }
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Daily Internal / Hire Rate (£)">
              <Input
                type="number"
                step="0.01"
                value={form.daily_rate}
                onChange={(e) =>
                  setForm((f) => ({ ...f, daily_rate: e.target.value }))
                }
                placeholder="25.00"
              />
            </Field>
            <Field label="Year">
              <Input
                type="number"
                value={form.year}
                onChange={(e) =>
                  setForm((f) => ({ ...f, year: e.target.value }))
                }
                placeholder="2024"
              />
            </Field>
            <Field label="Ownership">
              <Select
                value={form.owned ? "owned" : "hired"}
                onChange={(e) =>
                  setForm((f) => ({ ...f, owned: e.target.value === "owned" }))
                }
              >
                <option value="owned">Company Owned</option>
                <option value="hired">Hired In</option>
              </Select>
            </Field>
          </div>

          <Field label="Notes">
            <Textarea
              value={form.notes}
              onChange={(e) =>
                setForm((f) => ({ ...f, notes: e.target.value }))
              }
              placeholder="Calibration house details, racking notes, accessories..."
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <Btn variant="outline" onClick={() => setShowModal(false)}>
              Cancel
            </Btn>
            <Btn onClick={handleSave} loading={saving}>
              {editing ? "Save Changes" : "Add Equipment"}
            </Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
}
