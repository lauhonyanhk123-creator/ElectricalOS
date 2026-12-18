import { useState } from "react";
import {
  Plus,
  ShieldAlert,
  X,
  ChevronRight,
  Trash2,
  UserCheck,
  Check,
  Pencil,
  Printer,
} from "lucide-react";
import { Panel } from "../components/ui/Panel";
import { Badge } from "../components/ui/Badge";
import { Btn } from "../components/ui/Btn";
import { EmptyState } from "../components/ui/EmptyState";
import { Modal, Field, Input, Select, Textarea } from "../components/ui/Modal";
import { StatCard } from "../components/ui/StatCard";
import { formatDate, daysUntil } from "../lib/utils";
import { useApp } from "../store/AppContext";
import { useRole, isAtLeast } from "../hooks/useRole";
import {
  createRamsRecord,
  updateRamsRecord,
  deleteRamsRecord,
  acknowledgeRams,
} from "@workspace/api-client-react";
import { toRamsRecord } from "../lib/apiTransforms";
import { toast } from "sonner";
import type { RamsRecord, RamsRiskLevel, RamsStatus } from "../types";
import { useConfirm } from "../components/ui/ConfirmDialog";

const RISK_LEVELS: RamsRiskLevel[] = ["low", "medium", "high"];
const STATUSES: RamsStatus[] = ["draft", "active", "archived"];

const emptyHazard = {
  hazard: "",
  whoAtRisk: "",
  controls: "",
  riskBefore: "",
  riskAfter: "",
};

const ELECTRICAL_PPE_PRESETS = [
  "1000V VDE Insulated Gloves",
  "Arc-Rated Visor",
  "Lock-Off Kit & Proving Unit",
  "Dielectric Safety Boots",
  "Insulated Switchgear Matting",
  "Hard Hat",
  "Hi-Vis Vest",
  "Safety Glasses",
];

const ELECTRICAL_RAMS_TEMPLATES: {
  label: string;
  title: string;
  activity: string;
  riskLevel: RamsRiskLevel;
  ppe: string[];
  hazards: {
    hazard: string;
    whoAtRisk: string;
    controls: string;
    riskBefore: string;
    riskAfter: string;
  }[];
}[] = [
  {
    label: "GS38 Safe Isolation",
    title: "GS38 Safe Isolation & LV Switchgear Works",
    activity: "Lock-off, prove dead and LV distribution board modification",
    riskLevel: "high",
    ppe: [
      "1000V VDE Insulated Gloves",
      "Arc-Rated Visor",
      "Lock-Off Kit & Proving Unit",
      "Dielectric Safety Boots",
    ],
    hazards: [
      {
        hazard: "Electric shock or arc flash during LV isolation",
        whoAtRisk: "Electricians, building maintenance staff",
        controls:
          "Follow HSE GS38 prove-test-prove using CAT IV voltage indicator & proving unit; fit personal MCB/isolator padlock and caution notice.",
        riskBefore: "high",
        riskAfter: "low",
      },
    ],
  },
  {
    label: "Consumer Unit Change",
    title: "Domestic Consumer Unit Replacement & Part P Testing",
    activity: "Isolate incoming tails, replace Amendment 2 RCBO DB and test",
    riskLevel: "high",
    ppe: [
      "1000V VDE Insulated Gloves",
      "Lock-Off Kit & Proving Unit",
      "Safety Glasses",
    ],
    hazards: [
      {
        hazard: "Live unmetered meter tails / cut-out exposure",
        whoAtRisk: "Lead electrician, occupants",
        controls:
          "Engage main DP isolator or notify DNO; wear 1000V VDE gloves & insulated shrouded tools when working near sealed cut-out.",
        riskBefore: "high",
        riskAfter: "low",
      },
    ],
  },
  {
    label: "Commercial Containment",
    title: "Commercial Tray, Trunking & High-Bay Cabling",
    activity: "High-level galvanised tray installation and SWA cabling",
    riskLevel: "medium",
    ppe: [
      "Hard Hat",
      "Hi-Vis Vest",
      "Safety Glasses",
      "Dielectric Safety Boots",
    ],
    hazards: [
      {
        hazard: "Work at height from MEWP / podium tower & falling tools",
        whoAtRisk: "Installers, warehouse staff below",
        controls:
          "IPAF PAL card check, daily harness & guardrail inspection, barriers beneath work zone, tool lanyards.",
        riskBefore: "high",
        riskAfter: "low",
      },
    ],
  },
  {
    label: "Live Fault Finding & EICR",
    title: "Live Fault Finding & Periodic EICR Inspection",
    activity: "BS 7671 inspection, dead/live Ze/loop testing",
    riskLevel: "high",
    ppe: ["1000V VDE Insulated Gloves", "Arc-Rated Visor", "Safety Glasses"],
    hazards: [
      {
        hazard:
          "Inadvertent contact with unshrouded live busbars during Ze/PFC",
        whoAtRisk: "Inspecting electrician",
        controls:
          "Use fused GS38 leads (500mA HRC), CAT IV MFT probes with minimal exposed tips (<=4mm), barrier screen where cover removed.",
        riskBefore: "high",
        riskAfter: "low",
      },
    ],
  },
  {
    label: "EV Charger Section 722",
    title: "EV Chargepoint Installation (BS 7671 Section 722)",
    activity: "Dedicated RCBO/O-PEN feed & wall/pedestal charger fit",
    riskLevel: "medium",
    ppe: ["Dielectric Safety Boots", "Hi-Vis Vest", "Safety Glasses"],
    hazards: [
      {
        hazard: "PME open-PEN earth hazard / underground cable strike",
        whoAtRisk: "Electricians, public/drivers",
        controls:
          "Check DNO earthing/PME arrangement, verify integrated O-PEN protection or TT earth rod where required, and isolate circuit prior to commissioning.",
        riskBefore: "high",
        riskAfter: "low",
      },
    ],
  },
  {
    label: "Solar PV & Battery",
    title: "Solar PV Array DC Stringing & BESS Commissioning",
    activity: "Roof DC array cabling, inverter AC/DC isolation & G99 test",
    riskLevel: "high",
    ppe: [
      "1000V VDE Insulated Gloves",
      "Hard Hat",
      "Hi-Vis Vest",
      "Safety Glasses",
    ],
    hazards: [
      {
        hazard: "Live DC string voltage present whenever daylight hits panels",
        whoAtRisk: "Solar installers, electricians",
        controls:
          "Use DC rotary isolator lock-off, MC4 locking connectors (never unplug under load), dual-pole DC arc protection and edge fall arrest.",
        riskBefore: "high",
        riskAfter: "low",
      },
    ],
  },
];

const emptyForm = {
  jobId: "",
  title: "",
  activity: "",
  riskLevel: "medium" as RamsRiskLevel,
  reviewDate: "",
  ppe: "",
  methodSequence: "",
  emergencyProcedure: "",
  liveWorkPermitRequired: false,
  notes: "",
  hazards: [{ ...emptyHazard }],
};

export function RamsPage() {
  const confirm = useConfirm();
  const { state, dispatch } = useApp();
  const { rams, jobs } = state;
  const role = useRole();
  const canManage = isAtLeast(role, "manager");

  const [selected, setSelected] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [signName, setSignName] = useState("");
  const [signRole, setSignRole] = useState("");
  const [signing, setSigning] = useState(false);

  const filtered = rams.filter(
    (r) => statusFilter === "all" || r.status === statusFilter,
  );
  const selectedRams = selected ? rams.find((r) => r.id === selected) : null;

  const STATUS_OPTIONS = [
    { id: "all", label: "All" },
    { id: "draft", label: "Draft" },
    { id: "active", label: "Active" },
    { id: "archived", label: "Archived" },
  ];

  function reviewInfo(r: RamsRecord) {
    const days = daysUntil(r.review_date);
    if (days === null) return null;
    if (days <= 0)
      return { label: `Review overdue by ${Math.abs(days)}d`, danger: true };
    if (days <= 14) return { label: `Review due in ${days}d`, danger: false };
    return null;
  }

  function openNew() {
    setEditingId(null);
    setForm(emptyForm);
    setErrors({});
    setShowModal(true);
  }

  function openEdit(r: RamsRecord) {
    setEditingId(r.id);
    setForm({
      jobId: r.job_id ?? "",
      title: r.title,
      activity: r.activity,
      riskLevel: r.risk_level,
      reviewDate: r.review_date ?? "",
      ppe: r.ppe.join(", "),
      methodSequence: r.method_sequence ?? "",
      emergencyProcedure: r.emergency_procedure ?? "",
      liveWorkPermitRequired: Boolean(r.live_work_permit_required),
      notes: r.notes ?? "",
      hazards:
        r.hazards.length > 0
          ? r.hazards.map((h) => ({
              hazard: h.hazard,
              whoAtRisk: h.who_at_risk ?? "",
              controls: h.controls ?? "",
              riskBefore: h.risk_before ?? "",
              riskAfter: h.risk_after ?? "",
            }))
          : [{ ...emptyHazard }],
    });
    setErrors({});
    setShowModal(true);
  }

  function validate() {
    const e: Record<string, string> = {};
    if (!form.title.trim()) e.title = "Title is required";
    if (!form.activity.trim()) e.activity = "Activity is required";
    return e;
  }

  function updateHazard(
    idx: number,
    field: keyof typeof emptyHazard,
    value: string,
  ) {
    setForm((f) => ({
      ...f,
      hazards: f.hazards.map((h, i) =>
        i === idx ? { ...h, [field]: value } : h,
      ),
    }));
  }

  async function handleSubmit() {
    const e = validate();
    if (Object.keys(e).length) {
      setErrors(e);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        jobId: form.jobId || undefined,
        title: form.title.trim(),
        activity: form.activity.trim(),
        riskLevel: form.riskLevel,
        reviewDate: form.reviewDate || undefined,
        methodSequence: form.methodSequence.trim() || undefined,
        emergencyProcedure: form.emergencyProcedure.trim() || undefined,
        liveWorkPermitRequired: form.liveWorkPermitRequired,
        notes: form.notes || undefined,
        ppe: form.ppe
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean),
        hazards: form.hazards
          .filter((h) => h.hazard.trim())
          .map((h) => ({
            hazard: h.hazard.trim(),
            whoAtRisk: h.whoAtRisk || undefined,
            controls: h.controls || undefined,
            riskBefore: h.riskBefore || undefined,
            riskAfter: h.riskAfter || undefined,
          })),
      };
      if (editingId) {
        const result = await updateRamsRecord(editingId, payload as any);
        dispatch({
          type: "UPDATE_RAMS",
          id: editingId,
          updates: toRamsRecord(result),
        });
        setShowModal(false);
        setEditingId(null);
        toast.success(`${result.title} updated`);
      } else {
        const result = await createRamsRecord(payload as any);
        dispatch({ type: "ADD_RAMS", rams: toRamsRecord(result) });
        setShowModal(false);
        toast.success(`${result.title} created`);
      }
    } catch {
      toast.error(
        editingId
          ? "Failed to update RAMS record"
          : "Failed to create RAMS record",
      );
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(id: string, status: RamsStatus) {
    const prev = rams.find((r) => r.id === id);
    dispatch({ type: "UPDATE_RAMS", id, updates: { status } });
    try {
      await updateRamsRecord(id, { status });
    } catch {
      if (prev)
        dispatch({ type: "UPDATE_RAMS", id, updates: { status: prev.status } });
      toast.error("Failed to update status");
    }
  }

  async function handleDelete(id: string, title: string) {
    const ok = await confirm(`Delete "${title}"? This cannot be undone.`);
    if (!ok) return;
    try {
      await deleteRamsRecord(id);
      dispatch({ type: "REMOVE_RAMS", id });
      setSelected(null);
      toast.success(`${title} deleted`);
    } catch {
      toast.error("Failed to delete RAMS record");
    }
  }

  async function handleSign(ramsId: string) {
    if (!signName.trim()) return;
    setSigning(true);
    try {
      const result = await acknowledgeRams(ramsId, {
        name: signName.trim(),
        role: signRole || undefined,
      });
      dispatch({
        type: "UPDATE_RAMS",
        id: ramsId,
        updates: toRamsRecord(result),
      });
      setSignName("");
      setSignRole("");
      toast.success("Briefing acknowledged");
    } catch {
      toast.error("Failed to record sign-off");
    } finally {
      setSigning(false);
    }
  }

  const activeCount = rams.filter((r) => r.status === "active").length;
  const needsReviewCount = rams.filter((r) => {
    if (r.status !== "active") return false;
    const days = daysUntil(r.review_date);
    return days !== null && days <= 14;
  }).length;
  const unbriefedCount = rams.filter(
    (r) => r.status === "active" && !r.briefed_at,
  ).length;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold" style={{ color: "var(--ink)" }}>
            RAMS &amp; Toolbox Talks
          </h1>
          <p className="text-sm mt-0.5" style={{ color: "var(--muted)" }}>
            Risk assessments, method statements and site briefing sign-off
          </p>
        </div>
        {canManage && (
          <Btn onClick={openNew}>
            <Plus className="w-4 h-4" strokeWidth={1.5} /> New RAMS
          </Btn>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          accent
          label="Active"
          value={activeCount.toString()}
          sub="Live on site"
        />
        <StatCard
          danger={needsReviewCount > 0}
          label="Needs Review"
          value={needsReviewCount.toString()}
          sub="Due within 14 days"
          actionLabel={needsReviewCount > 0 ? "View" : undefined}
          onAction={() => setStatusFilter("active")}
        />
        <StatCard
          danger={unbriefedCount > 0}
          label="Unbriefed"
          value={unbriefedCount.toString()}
          sub="Active, no sign-off yet"
        />
        <StatCard
          label="Draft"
          value={rams.filter((r) => r.status === "draft").length.toString()}
          sub="Not yet issued"
        />
      </div>

      <div
        className="flex items-center gap-1 overflow-x-auto overflow-y-hidden"
        style={{ borderBottom: "1px solid var(--border)" }}
      >
        {STATUS_OPTIONS.map((opt) => {
          const count =
            opt.id === "all"
              ? rams.length
              : rams.filter((r) => r.status === opt.id).length;
          return (
            <button
              key={opt.id}
              onClick={() => setStatusFilter(opt.id)}
              className="px-4 py-2.5 text-sm transition-colors whitespace-nowrap flex items-center gap-1.5"
              style={
                statusFilter === opt.id
                  ? {
                      color: "var(--ink)",
                      fontWeight: 600,
                      borderBottom: "2px solid var(--accent)",
                      marginBottom: "-1px",
                    }
                  : { color: "var(--muted)" }
              }
            >
              {opt.label}
              <span
                className="inline-flex items-center justify-center px-1.5 text-[11px] font-bold"
                style={{
                  fontFamily: "var(--font-heading)",
                  backgroundColor:
                    statusFilter === opt.id
                      ? "var(--accent-bg)"
                      : "var(--surface-3)",
                  color:
                    statusFilter === opt.id
                      ? "var(--accent)"
                      : "var(--muted-2)",
                  minWidth: "18px",
                }}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className={selectedRams ? "xl:col-span-2" : "xl:col-span-3"}>
          <Panel title="RAMS Register" badge={filtered.length} noPad>
            {filtered.length === 0 ? (
              <EmptyState
                icon={ShieldAlert}
                title={
                  rams.length === 0
                    ? "No RAMS records yet"
                    : "No records match this filter"
                }
                description={
                  rams.length === 0
                    ? "Build a risk assessment and method statement for each high-risk activity, then record who's been briefed on it."
                    : "Try a different status filter."
                }
                primaryLabel={
                  rams.length === 0 && canManage
                    ? "Create your first RAMS"
                    : undefined
                }
                onPrimary={rams.length === 0 && canManage ? openNew : undefined}
              />
            ) : (
              filtered.map((r, i) => {
                const review = reviewInfo(r);
                const needsAttention =
                  r.status === "active" && (!!review || !r.briefed_at);
                return (
                  <div
                    key={r.id}
                    onClick={() => setSelected(selected === r.id ? null : r.id)}
                    className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 px-5 py-4 cursor-pointer transition-colors hover:bg-[var(--surface-2)] group"
                    style={{
                      borderBottom:
                        i < filtered.length - 1
                          ? "1px solid var(--border)"
                          : "none",
                      backgroundColor:
                        selected === r.id ? "var(--surface-2)" : undefined,
                      borderLeft: `3px solid ${
                        review?.danger
                          ? "var(--danger)"
                          : needsAttention
                            ? "var(--warning)"
                            : "transparent"
                      }`,
                    }}
                  >
                    <div
                      className="w-8 h-8 flex items-center justify-center flex-shrink-0"
                      style={{
                        backgroundColor: "var(--surface-3)",
                        border: "1px solid var(--border)",
                      }}
                    >
                      <ShieldAlert
                        className="w-3.5 h-3.5"
                        strokeWidth={1.5}
                        style={{ color: "var(--muted-2)" }}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span
                          className="text-sm font-semibold truncate"
                          style={{ color: "var(--ink)" }}
                        >
                          {r.title}
                        </span>
                        <Badge status={r.risk_level} />
                      </div>
                      <div
                        className="text-xs flex items-center gap-2 truncate"
                        style={{ color: "var(--muted)" }}
                      >
                        <span>{r.activity}</span>
                        {r.job_title && (
                          <>
                            <span>&middot;</span>
                            <span>{r.job_title}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 flex-shrink-0">
                      {review && (
                        <span
                          className="text-[11px] font-semibold"
                          style={{
                            color: review.danger
                              ? "var(--danger)"
                              : "var(--warning)",
                          }}
                        >
                          {review.label}
                        </span>
                      )}
                      <Badge status={r.status} />
                      <ChevronRight
                        className="w-4 h-4 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                        strokeWidth={1.5}
                        style={{ color: "var(--muted)" }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </Panel>
        </div>

        {selectedRams && (
          <div>
            <Panel
              actions={
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => window.print()}
                    aria-label="Print RAMS"
                    title="Print RAMS"
                    className="p-1 transition-colors hover:bg-[var(--surface-3)]"
                    style={{ color: "var(--muted)" }}
                  >
                    <Printer className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                  {canManage && (
                    <button
                      onClick={() => openEdit(selectedRams)}
                      aria-label="Edit RAMS"
                      title="Edit RAMS"
                      className="p-1 transition-colors hover:bg-[var(--surface-3)]"
                      style={{ color: "var(--muted)" }}
                    >
                      <Pencil className="w-4 h-4" strokeWidth={1.5} />
                    </button>
                  )}
                  {canManage && (
                    <button
                      onClick={() =>
                        handleDelete(selectedRams.id, selectedRams.title)
                      }
                      aria-label="Delete RAMS"
                      className="p-1 transition-colors hover:bg-red-50"
                      style={{ color: "var(--danger)" }}
                    >
                      <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                    </button>
                  )}
                  <button
                    onClick={() => setSelected(null)}
                    aria-label="Close RAMS details"
                    className="p-1 transition-colors hover:bg-[var(--surface-3)]"
                    style={{ color: "var(--muted)" }}
                  >
                    <X className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </div>
              }
            >
              <div className="space-y-6">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <Badge status={selectedRams.status} />
                    <Badge status={selectedRams.risk_level} />
                  </div>
                  <p
                    className="text-lg font-semibold"
                    style={{
                      color: "var(--ink)",
                      fontFamily: "var(--font-heading)",
                    }}
                  >
                    {selectedRams.title}
                  </p>
                  <p
                    className="text-sm mt-0.5"
                    style={{ color: "var(--muted)" }}
                  >
                    {selectedRams.activity}
                    {selectedRams.job_title
                      ? ` · ${selectedRams.job_title}`
                      : ""}
                  </p>
                </div>

                {canManage && (
                  <div>
                    <p
                      className="text-[10px] font-bold uppercase tracking-widest mb-2"
                      style={{ color: "var(--muted)" }}
                    >
                      Status
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {STATUSES.map((s) => (
                        <button
                          key={s}
                          onClick={() => updateStatus(selectedRams.id, s)}
                          className="px-2.5 py-1.5 text-xs font-medium transition-colors capitalize"
                          style={
                            selectedRams.status === s
                              ? {
                                  backgroundColor: "var(--accent)",
                                  color: "#ffffff",
                                }
                              : {
                                  backgroundColor: "transparent",
                                  color: "var(--ink-2)",
                                  border: "1px solid var(--border)",
                                }
                          }
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {selectedRams.hazards.length > 0 && (
                  <div>
                    <p
                      className="text-[10px] font-bold uppercase tracking-widest mb-2"
                      style={{ color: "var(--muted)" }}
                    >
                      Hazards &amp; Controls
                    </p>
                    <div className="space-y-2">
                      {selectedRams.hazards.map((h, i) => (
                        <div
                          key={i}
                          className="p-2.5 text-xs space-y-1"
                          style={{
                            backgroundColor: "var(--surface-2)",
                            border: "1px solid var(--border)",
                          }}
                        >
                          <p
                            className="font-semibold"
                            style={{ color: "var(--ink)" }}
                          >
                            {h.hazard}
                          </p>
                          {h.who_at_risk && (
                            <p style={{ color: "var(--muted)" }}>
                              Who's at risk: {h.who_at_risk}
                            </p>
                          )}
                          {h.controls && (
                            <p style={{ color: "var(--muted)" }}>
                              Controls: {h.controls}
                            </p>
                          )}
                          {(h.risk_before || h.risk_after) && (
                            <p style={{ color: "var(--muted)" }}>
                              Risk: {h.risk_before ?? "—"} →{" "}
                              {h.risk_after ?? "—"}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {selectedRams.ppe.length > 0 && (
                  <div>
                    <p
                      className="text-[10px] font-bold uppercase tracking-widest mb-2"
                      style={{ color: "var(--muted)" }}
                    >
                      PPE Required
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedRams.ppe.map((p) => (
                        <span
                          key={p}
                          className="px-2 py-1 text-xs"
                          style={{
                            backgroundColor: "var(--surface-3)",
                            color: "var(--ink-2)",
                          }}
                        >
                          {p}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div
                  className="pt-2"
                  style={{ borderTop: "1px solid var(--border)" }}
                >
                  <div className="flex justify-between items-center py-2">
                    <span
                      className="text-xs font-medium"
                      style={{ color: "var(--muted)" }}
                    >
                      Review Date
                    </span>
                    <span
                      className="text-sm font-mono tnum"
                      style={{ color: "var(--ink)" }}
                    >
                      {selectedRams.review_date
                        ? formatDate(selectedRams.review_date)
                        : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between items-center py-2">
                    <span
                      className="text-xs font-medium"
                      style={{ color: "var(--muted)" }}
                    >
                      First Briefed
                    </span>
                    <span className="text-sm" style={{ color: "var(--ink)" }}>
                      {selectedRams.briefed_at
                        ? `${formatDate(selectedRams.briefed_at)} by ${selectedRams.briefed_by ?? "—"}`
                        : "Not yet briefed"}
                    </span>
                  </div>
                </div>

                <div>
                  <p
                    className="text-[10px] font-bold uppercase tracking-widest mb-2"
                    style={{ color: "var(--muted)" }}
                  >
                    Toolbox Talk Sign-Off ({selectedRams.attendees.length})
                  </p>
                  <div className="space-y-1.5 mb-3">
                    {selectedRams.attendees.length === 0 ? (
                      <p
                        className="text-xs"
                        style={{ color: "var(--muted-2)" }}
                      >
                        No one has signed in to this briefing yet.
                      </p>
                    ) : (
                      selectedRams.attendees.map((a, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-between text-xs px-2.5 py-1.5"
                          style={{ backgroundColor: "var(--surface-2)" }}
                        >
                          <span style={{ color: "var(--ink)" }}>
                            {a.name}
                            {a.role ? ` · ${a.role}` : ""}
                          </span>
                          {a.acknowledged ? (
                            <span
                              className="flex items-center gap-1 font-semibold"
                              style={{ color: "var(--success)" }}
                            >
                              <Check className="w-3 h-3" strokeWidth={2} />
                              {a.acknowledged_at
                                ? formatDate(a.acknowledged_at)
                                : "Signed"}
                            </span>
                          ) : (
                            <span style={{ color: "var(--muted-2)" }}>
                              Not signed
                            </span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Input
                      value={signName}
                      onChange={(e) => setSignName(e.target.value)}
                      placeholder="Your name"
                      className="flex-1"
                    />
                    <Input
                      value={signRole}
                      onChange={(e) => setSignRole(e.target.value)}
                      placeholder="Role (optional)"
                      className="flex-1"
                    />
                    <Btn
                      onClick={() => handleSign(selectedRams.id)}
                      disabled={signing || !signName.trim()}
                      aria-label="Record briefing sign-off"
                    >
                      <UserCheck className="w-4 h-4" strokeWidth={1.5} />
                    </Btn>
                  </div>
                </div>

                {(selectedRams.method_sequence ||
                  selectedRams.emergency_procedure ||
                  selectedRams.live_work_permit_required) && (
                  <div
                    className="space-y-3 pt-2"
                    style={{ borderTop: "1px solid var(--border)" }}
                  >
                    {selectedRams.live_work_permit_required && (
                      <div
                        className="px-2.5 py-1.5 text-xs font-semibold"
                        style={{
                          backgroundColor: "var(--danger-bg)",
                          color: "var(--danger)",
                          border: "1px solid rgba(178,58,38,0.25)",
                        }}
                      >
                        EAWR Reg 14 Live-Work Justification / Permit Required
                      </div>
                    )}
                    {selectedRams.method_sequence && (
                      <div>
                        <p
                          className="text-[10px] font-bold uppercase tracking-widest mb-1"
                          style={{ color: "var(--muted)" }}
                        >
                          Safe Method Sequence
                        </p>
                        <p
                          className="text-xs leading-relaxed whitespace-pre-line"
                          style={{ color: "var(--ink-2)" }}
                        >
                          {selectedRams.method_sequence}
                        </p>
                      </div>
                    )}
                    {selectedRams.emergency_procedure && (
                      <div>
                        <p
                          className="text-[10px] font-bold uppercase tracking-widest mb-1"
                          style={{ color: "var(--muted)" }}
                        >
                          Emergency / Isolation Recovery
                        </p>
                        <p
                          className="text-xs leading-relaxed whitespace-pre-line"
                          style={{ color: "var(--ink-2)" }}
                        >
                          {selectedRams.emergency_procedure}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {selectedRams.notes && (
                  <div
                    className="pt-2"
                    style={{ borderTop: "1px solid var(--border)" }}
                  >
                    <p
                      className="text-[10px] font-bold uppercase tracking-widest mb-2"
                      style={{ color: "var(--muted)" }}
                    >
                      Notes
                    </p>
                    <p
                      className="text-sm leading-relaxed"
                      style={{ color: "var(--ink-2)" }}
                    >
                      {selectedRams.notes}
                    </p>
                  </div>
                )}
              </div>
            </Panel>
          </div>
        )}
      </div>

      <Modal
        open={showModal}
        onClose={() => {
          setShowModal(false);
          setEditingId(null);
        }}
        title={editingId ? "Edit RAMS Record" : "New RAMS Record"}
        wide
      >
        <div className="space-y-4">
          <div>
            <div
              className="text-[11px] font-bold uppercase tracking-wider mb-1.5"
              style={{
                color: "var(--muted)",
                fontFamily: "var(--font-heading)",
              }}
            >
              Electrical RAMS Templates (Optional Quick-Fill)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ELECTRICAL_RAMS_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      title: tpl.title,
                      activity: tpl.activity,
                      riskLevel: tpl.riskLevel,
                      ppe: tpl.ppe.join(", "),
                      hazards: tpl.hazards.map((h) => ({ ...h })),
                    }))
                  }
                  className="px-2.5 py-1 text-xs font-medium border transition-colors hover:bg-[var(--surface-2)]"
                  style={{
                    borderColor: "var(--border)",
                    color: "var(--accent-hover)",
                    backgroundColor: "var(--surface)",
                  }}
                >
                  + {tpl.label}
                </button>
              ))}
            </div>
          </div>
          <Field label="Title" required>
            <Input
              value={form.title}
              onChange={(e) =>
                setForm((f) => ({ ...f, title: e.target.value }))
              }
              placeholder="e.g. GS38 Safe Isolation — Main Switchboard"
            />
            {errors.title && (
              <p className="mt-1 text-xs" style={{ color: "var(--danger)" }}>
                {errors.title}
              </p>
            )}
          </Field>
          <Field label="Activity" required>
            <Input
              value={form.activity}
              onChange={(e) =>
                setForm((f) => ({ ...f, activity: e.target.value }))
              }
              placeholder="e.g. Lock-off, prove dead and 3-phase DB swap"
            />
            {errors.activity && (
              <p className="mt-1 text-xs" style={{ color: "var(--danger)" }}>
                {errors.activity}
              </p>
            )}
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Risk Level">
              <Select
                value={form.riskLevel}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    riskLevel: e.target.value as RamsRiskLevel,
                  }))
                }
              >
                {RISK_LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {l[0].toUpperCase() + l.slice(1)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Related Job">
              <Select
                value={form.jobId}
                onChange={(e) =>
                  setForm((f) => ({ ...f, jobId: e.target.value }))
                }
              >
                <option value="">None</option>
                {jobs
                  .filter((j) => j.status === "active" || j.status === "quoted")
                  .map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.job_number} — {j.title}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Review Date">
              <Input
                type="date"
                value={form.reviewDate}
                onChange={(e) =>
                  setForm((f) => ({ ...f, reviewDate: e.target.value }))
                }
              />
            </Field>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <div
                className="text-xs font-mono uppercase tracking-wider"
                style={{ color: "var(--muted)" }}
              >
                Hazards &amp; Controls
              </div>
              <button
                type="button"
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    hazards: [...f.hazards, { ...emptyHazard }],
                  }))
                }
                className="text-xs font-semibold"
                style={{ color: "var(--accent)" }}
              >
                + Add hazard
              </button>
            </div>
            <div className="space-y-3">
              {form.hazards.map((h, idx) => (
                <div
                  key={idx}
                  className="p-3 space-y-2"
                  style={{
                    backgroundColor: "var(--surface-2)",
                    border: "1px solid var(--border)",
                  }}
                >
                  <div className="flex items-center gap-2">
                    <Input
                      value={h.hazard}
                      onChange={(e) =>
                        updateHazard(idx, "hazard", e.target.value)
                      }
                      placeholder="Hazard (e.g. Electric shock / arc flash)"
                      className="flex-1"
                    />
                    {form.hazards.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            hazards: f.hazards.filter((_, i) => i !== idx),
                          }))
                        }
                        style={{ color: "var(--danger)" }}
                      >
                        <X className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      value={h.whoAtRisk}
                      onChange={(e) =>
                        updateHazard(idx, "whoAtRisk", e.target.value)
                      }
                      placeholder="Who's at risk"
                    />
                    <Input
                      value={h.controls}
                      onChange={(e) =>
                        updateHazard(idx, "controls", e.target.value)
                      }
                      placeholder="Control measures"
                    />
                    <Input
                      value={h.riskBefore}
                      onChange={(e) =>
                        updateHazard(idx, "riskBefore", e.target.value)
                      }
                      placeholder="Risk before (e.g. High)"
                    />
                    <Input
                      value={h.riskAfter}
                      onChange={(e) =>
                        updateHazard(idx, "riskAfter", e.target.value)
                      }
                      placeholder="Risk after (e.g. Low)"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <Field
            label="PPE Required"
            hint="Comma-separated or quick-select presets"
          >
            <div className="flex flex-wrap gap-1.5 mb-2">
              {ELECTRICAL_PPE_PRESETS.map((item) => {
                const selected = form.ppe
                  .split(",")
                  .map((s) => s.trim().toLowerCase())
                  .includes(item.toLowerCase());
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() =>
                      setForm((f) => {
                        const existing = f.ppe
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean);
                        const next = existing.some(
                          (s) => s.toLowerCase() === item.toLowerCase(),
                        )
                          ? existing.filter(
                              (s) => s.toLowerCase() !== item.toLowerCase(),
                            )
                          : [...existing, item];
                        return { ...f, ppe: next.join(", ") };
                      })
                    }
                    style={{
                      backgroundColor: selected
                        ? "var(--ink-navy)"
                        : "var(--surface-2)",
                      color: selected ? "#ffffff" : "var(--ink-2)",
                      borderColor: selected
                        ? "var(--ink-navy)"
                        : "var(--border)",
                    }}
                    className="px-2 py-1 text-[11px] font-medium rounded border transition-colors"
                  >
                    {selected ? "✓ " : "+ "}
                    {item}
                  </button>
                );
              })}
            </div>
            <Input
              value={form.ppe}
              onChange={(e) => setForm((f) => ({ ...f, ppe: e.target.value }))}
              placeholder="1000V VDE Insulated Gloves, Lock-Off Kit & Proving Unit, Safety Boots"
            />
          </Field>

          <Field label="Safe Method Sequence">
            <Textarea
              value={form.methodSequence}
              onChange={(e) =>
                setForm((f) => ({ ...f, methodSequence: e.target.value }))
              }
              placeholder="1. Confirm EAWR safe isolation & LOTO&#10;2. Prove dead with GS38 tester + proving unit&#10;3. Complete termination & BS 7671 dead/live tests"
              rows={3}
            />
          </Field>

          <Field label="Emergency & First Aid Procedure">
            <Textarea
              value={form.emergencyProcedure}
              onChange={(e) =>
                setForm((f) => ({ ...f, emergencyProcedure: e.target.value }))
              }
              placeholder="Nearest A&E, main intake isolator location, electric shock first aider on site..."
              rows={2}
            />
          </Field>

          <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
            <input
              type="checkbox"
              checked={form.liveWorkPermitRequired}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  liveWorkPermitRequired: e.target.checked,
                }))
              }
            />
            <span style={{ color: "var(--ink-2)" }}>
              EAWR Reg 14 Live-Work Permit Required (live testing / fault
              finding only)
            </span>
          </label>

          <Field label="Notes">
            <Textarea
              value={form.notes}
              onChange={(e) =>
                setForm((f) => ({ ...f, notes: e.target.value }))
              }
              placeholder="Any relevant notes..."
              rows={2}
            />
          </Field>

          <div className="flex gap-3 pt-2">
            <Btn
              className="flex-1 justify-center"
              onClick={handleSubmit}
              disabled={saving}
            >
              {saving
                ? editingId
                  ? "Saving…"
                  : "Creating…"
                : editingId
                  ? "Save Changes"
                  : "Create RAMS"}
            </Btn>
            <Btn
              variant="ghost"
              onClick={() => {
                setShowModal(false);
                setEditingId(null);
              }}
            >
              Cancel
            </Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
}
