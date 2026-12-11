import { useState } from "react";
import {
  Plus,
  Search,
  AlertTriangle,
  X,
  ChevronRight,
  Trash2,
  Pencil,
} from "lucide-react";
import { Panel } from "../components/ui/Panel";
import { Badge } from "../components/ui/Badge";
import { Btn } from "../components/ui/Btn";
import { StatCard } from "../components/ui/StatCard";
import { Modal, Field, Input, Select, Textarea } from "../components/ui/Modal";
import { cn, formatDate, daysUntil } from "../lib/utils";
import { useApp } from "../store/AppContext";
import {
  createSubcontractor,
  updateSubcontractor,
  deleteSubcontractor,
} from "@workspace/api-client-react";
import { toSubcontractor } from "../lib/apiTransforms";
import { toast } from "sonner";
import type { CISStatus, Subcontractor } from "../types";
import { useConfirm } from "../components/ui/ConfirmDialog";

const CIS_STATUSES: CISStatus[] = [
  "gross",
  "verified_net",
  "net",
  "unmatched",
  "unverified",
];

const CIS_LABELS: Record<CISStatus, string> = {
  gross: "Gross (0%)",
  verified_net: "Verified Net (20%)",
  net: "Net (20%)",
  unmatched: "Unmatched (30%)",
  unverified: "Unverified (30%)",
};

const emptyForm = {
  company_name: "",
  contact_name: "",
  trade: "",
  email: "",
  phone: "",
  utr_number: "",
  cis_status: "net" as CISStatus,
  cis_verification_number: "",
  cis_verified_at: "",
  ecs_card_number: "",
  ecs_card_expiry: "",
  eighteenth_edition: false,
  testing_qual: "",
  scheme_membership: "",
  scheme_number: "",
  public_liability_expiry: "",
  notes: "",
};

export function SubcontractorsPage() {
  const confirm = useConfirm();
  const { state, dispatch } = useApp();
  const { subcontractors } = state;

  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<"all" | "active" | "inactive">("all");
  const [actionNeededOnly, setActionNeededOnly] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const filtered = subcontractors.filter((s) => {
    if (tab === "active" && !s.active) return false;
    if (tab === "inactive" && s.active) return false;
    if (actionNeededOnly && getDocWarnings(s).length === 0) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      s.company_name.toLowerCase().includes(q) ||
      (s.contact_name ?? "").toLowerCase().includes(q) ||
      (s.trade ?? "").toLowerCase().includes(q)
    );
  });

  const selectedSub = selected
    ? subcontractors.find((s) => s.id === selected)
    : null;

  function getDocWarnings(sub: (typeof subcontractors)[0]) {
    const warnings: string[] = [];
    const plDays = daysUntil(sub.public_liability_expiry);
    if (plDays !== null && plDays <= 30)
      warnings.push(
        `PL Insurance ${plDays <= 0 ? "EXPIRED" : `expires in ${plDays}d`}`,
      );
    const ecsDays = daysUntil(sub.ecs_card_expiry);
    if ((sub.ecs_card_number || sub.ecs_card_expiry) && ecsDays !== null && ecsDays <= 60)
      warnings.push(
        `ECS Card ${ecsDays <= 0 ? "EXPIRED" : `expires in ${ecsDays}d`}`,
      );
    return warnings;
  }

  function openNew() {
    setEditingId(null);
    setForm(emptyForm);
    setErrors({});
    setShowModal(true);
  }

  function openEdit(sub: Subcontractor) {
    setEditingId(sub.id);
    setForm({
      company_name: sub.company_name,
      contact_name: sub.contact_name ?? "",
      trade: sub.trade ?? "",
      email: sub.email ?? "",
      phone: sub.phone ?? "",
      utr_number: sub.utr_number ?? "",
      cis_status: sub.cis_status,
      cis_verification_number: sub.cis_verification_number ?? "",
      cis_verified_at: sub.cis_verified_at ?? "",
      ecs_card_number: sub.ecs_card_number ?? "",
      ecs_card_expiry: sub.ecs_card_expiry ?? "",
      eighteenth_edition: sub.eighteenth_edition ?? false,
      testing_qual: sub.testing_qual ?? "",
      scheme_membership: sub.scheme_membership ?? "",
      scheme_number: sub.scheme_number ?? "",
      public_liability_expiry: sub.public_liability_expiry ?? "",
      notes: sub.notes ?? "",
    });
    setErrors({});
    setShowModal(true);
  }

  function validate() {
    const e: Record<string, string> = {};
    if (!form.company_name.trim()) e.company_name = "Company name is required";
    if (form.utr_number.trim()) {
      const digits = form.utr_number.replace(/\s+/g, "");
      if (!/^\d{10}$/.test(digits)) {
        e.utr_number = "UK HMRC UTR must be exactly 10 digits";
      }
    }
    return e;
  }

  async function handleSubmit() {
    const e = validate();
    if (Object.keys(e).length) {
      setErrors(e);
      return;
    }
    setSaving(true);
    try {
      const deductionRate =
        form.cis_status === "gross"
          ? 0
          : form.cis_status === "net" || form.cis_status === "verified_net"
            ? 20
            : 30;
      const payload = {
        companyName: form.company_name.trim(),
        contactName: form.contact_name || undefined,
        trade: form.trade || undefined,
        email: form.email || undefined,
        phone: form.phone || undefined,
        utrNumber: form.utr_number ? form.utr_number.replace(/\s+/g, "") : undefined,
        cisStatus: form.cis_status,
        cisDeductionRate: deductionRate,
        cisVerificationNumber: form.cis_verification_number.trim() || undefined,
        cisVerifiedAt: form.cis_verified_at || undefined,
        ecsCardNumber: form.ecs_card_number || undefined,
        ecsCardExpiry: form.ecs_card_expiry || undefined,
        eighteenthEdition: form.eighteenth_edition,
        testingQual: form.testing_qual || undefined,
        schemeMembership: form.scheme_membership || undefined,
        schemeNumber: form.scheme_number || undefined,
        publicLiabilityExpiry: form.public_liability_expiry || undefined,
        notes: form.notes || undefined,
      };
      if (editingId) {
        const result = await updateSubcontractor(editingId, payload as any);
        dispatch({
          type: "UPDATE_SUBCONTRACTOR",
          id: editingId,
          updates: toSubcontractor(result),
        });
        setShowModal(false);
        toast.success("Subcontractor updated");
      } else {
        const result = await createSubcontractor(payload as any);
        dispatch({ type: "ADD_SUBCONTRACTOR", sub: toSubcontractor(result) });
        setShowModal(false);
        toast.success(`${result.companyName} added`);
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : editingId
            ? "Failed to update subcontractor"
            : "Failed to add subcontractor",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string, name: string) {
    const ok = await confirm(
      `Delete ${name}? This cannot be undone.`,
    );
    if (!ok) return;
    try {
      await deleteSubcontractor(id);
      dispatch({ type: "REMOVE_SUBCONTRACTOR", id });
      setSelected(null);
      toast.success(`${name} deleted`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to delete subcontractor",
      );
    }
  }

  return (
    <div className="max-w-[1600px] mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1
            className="text-2xl font-semibold"
            style={{
              color: "var(--ink)",
              fontFamily: "var(--font-heading)",
              letterSpacing: "-0.02em",
            }}
          >
            Subcontractors
          </h1>
          <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>
            CIS, compliance and document tracking
          </p>
        </div>
        <Btn onClick={openNew}>
          <Plus className="w-4 h-4" /> Add Subcontractor
        </Btn>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          accent
          label="On The Books"
          value={subcontractors.length}
          sub={`${subcontractors.filter((s) => s.active).length} active`}
        />
        <StatCard
          danger={
            subcontractors.filter((s) => getDocWarnings(s).length > 0).length >
            0
          }
          label="Action Needed"
          value={
            subcontractors.filter((s) => getDocWarnings(s).length > 0).length
          }
          sub="Compliance docs expiring"
          actionLabel={
            subcontractors.filter((s) => getDocWarnings(s).length > 0).length >
            0
              ? "Verify"
              : undefined
          }
          onAction={() => setActionNeededOnly(true)}
        />
        <StatCard
          label="CIS Due"
          value={
            subcontractors.filter((s) => s.cis_status === "unverified").length
          }
          sub="Awaiting verification"
        />
        <StatCard
          label="Net 20%"
          value={
            subcontractors.filter(
              (s) => s.cis_status === "net" || s.cis_status === "verified_net",
            ).length
          }
          sub="Standard deduction"
        />
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mt-2">
        <div
          className="flex items-center gap-1 overflow-x-auto overflow-y-hidden"
          style={{ borderBottom: "1px solid var(--border)" }}
        >
          {(
            [
              { id: "all", label: "All" },
              { id: "active", label: "Active" },
              { id: "inactive", label: "Inactive" },
            ] as const
          ).map(({ id: t, label }) => {
            const count =
              t === "all"
                ? subcontractors.length
                : subcontractors.filter((s) =>
                    t === "active" ? s.active : !s.active,
                  ).length;
            return (
              <button
                key={t}
                onClick={() => setTab(t)}
                className="px-4 py-2.5 text-sm transition-colors whitespace-nowrap flex items-center gap-1.5"
                style={
                  tab === t
                    ? {
                        color: "var(--ink)",
                        fontWeight: 600,
                        borderBottom: "2px solid var(--accent)",
                        marginBottom: "-1px",
                      }
                    : { color: "var(--muted)", fontWeight: 500 }
                }
              >
                {label}
                <span
                  className="inline-flex items-center justify-center px-1.5 text-[11px] font-bold"
                  style={{
                    fontFamily: "var(--font-heading)",
                    backgroundColor:
                      tab === t ? "var(--accent-bg)" : "var(--surface-3)",
                    color: tab === t ? "var(--accent)" : "var(--muted-2)",
                    minWidth: "18px",
                  }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          {actionNeededOnly && (
            <button
              onClick={() => setActionNeededOnly(false)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold uppercase tracking-wider"
              style={{
                backgroundColor: "var(--danger-bg)",
                color: "var(--danger)",
                border: "1px solid rgba(178,58,38,0.3)",
              }}
            >
              Action needed only
              <X className="w-3 h-3" strokeWidth={1.5} />
            </button>
          )}
          <div className="relative">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4"
              strokeWidth={1.5}
              style={{ color: "var(--muted-2)" }}
            />
            <input
              type="text"
              placeholder="Search subcontractors..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 pr-4 py-2 text-sm w-full sm:w-64 focus:outline-none transition-colors"
              style={{
                backgroundColor: "var(--surface)",
                border: "1px solid var(--border)",
                color: "var(--ink)",
              }}
              onFocus={(e) => (e.target.style.borderColor = "var(--accent)")}
              onBlur={(e) => (e.target.style.borderColor = "var(--border)")}
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div
            className={
              selectedSub
                ? "lg:col-span-2 space-y-6"
                : "lg:col-span-3 space-y-6"
            }
          >
            <Panel noPad>
              {filtered.length === 0 ? (
                <p
                  className="text-center py-12 text-sm"
                  style={{ color: "var(--muted-2)" }}
                >
                  No subcontractors found
                </p>
              ) : (
                filtered.map((sub, i) => {
                  const warnings = getDocWarnings(sub);
                  return (
                    <div
                      key={sub.id}
                      onClick={() =>
                        setSelected(selected === sub.id ? null : sub.id)
                      }
                      className="flex items-center gap-4 px-5 py-4 cursor-pointer group transition-colors hover:bg-[var(--surface-2)]"
                      style={{
                        borderBottom:
                          i < filtered.length - 1
                            ? "1px solid var(--border)"
                            : "none",
                        backgroundColor:
                          selected === sub.id ? "var(--surface-2)" : undefined,
                      }}
                    >
                      <div
                        className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 transition-colors"
                        style={{
                          backgroundColor:
                            selected === sub.id
                              ? "var(--accent)"
                              : "var(--surface-3)",
                          color:
                            selected === sub.id ? "#ffffff" : "var(--muted-2)",
                          fontFamily: "var(--font-heading)",
                        }}
                      >
                        {sub.company_name[0]}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span
                            className="text-sm font-semibold truncate transition-colors group-hover:text-[var(--accent)]"
                            style={{ color: "var(--ink)" }}
                          >
                            {sub.company_name}
                          </span>
                          {warnings.length > 0 && (
                            <AlertTriangle
                              className="w-3.5 h-3.5 flex-shrink-0"
                              style={{ color: "var(--warning)" }}
                            />
                          )}
                        </div>
                        <div
                          className="text-[13px] flex items-center gap-2"
                          style={{ color: "var(--muted)" }}
                        >
                          <span className="truncate">{sub.trade ?? "—"}</span>
                          <span
                            className="w-1 h-1 rounded-full"
                            style={{ backgroundColor: "var(--border)" }}
                          />
                          <span className="truncate">
                            {sub.contact_name ?? "—"}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 flex-shrink-0">
                        <Badge status={sub.cis_status} />
                        {sub.ecs_card_number && (
                          <span
                            className="text-[10px] px-2 py-0.5 rounded hidden md:block font-mono font-bold uppercase tracking-wider"
                            style={{
                              color: "var(--accent)",
                              backgroundColor: "var(--accent-bg)",
                            }}
                          >
                            ECS {sub.ecs_card_number}
                          </span>
                        )}
                        {sub.eighteenth_edition && (
                          <span
                            className="text-[10px] px-2 py-0.5 rounded hidden lg:block font-bold uppercase tracking-wider"
                            style={{
                              color: "var(--success)",
                              backgroundColor: "var(--success-bg)",
                            }}
                          >
                            18TH ED
                          </span>
                        )}
                        <div
                          className="text-xs text-right hidden xl:block font-mono tnum w-28"
                          style={{ color: "var(--muted)" }}
                        >
                          {sub.utr_number ? sub.utr_number : "—"}
                        </div>
                        <ChevronRight
                          className={cn(
                            "w-4 h-4 flex-shrink-0 transition-opacity",
                            selected === sub.id
                              ? "opacity-100"
                              : "opacity-0 group-hover:opacity-100",
                          )}
                          style={{ color: "var(--muted)" }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </Panel>
          </div>

          {selectedSub && (
            <div className="space-y-6">
              <Panel
                actions={
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => openEdit(selectedSub)}
                      className="el-icon-btn hover:bg-[var(--surface-3)] transition-colors"
                      style={{ color: "var(--muted)" }}
                      aria-label="Edit subcontractor"
                      title="Edit subcontractor"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() =>
                        handleDelete(selectedSub.id, selectedSub.company_name)
                      }
                      aria-label="Delete subcontractor"
                      className="el-icon-btn hover:bg-red-50 transition-colors"
                      style={{ color: "var(--danger)" }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setSelected(null)}
                      aria-label="Close subcontractor details"
                      className="el-icon-btn hover:bg-[var(--surface-3)] transition-colors"
                      style={{ color: "var(--muted)" }}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                }
              >
                <div className="space-y-6">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <Badge status={selectedSub.cis_status} />
                      {!selectedSub.active && (
                        <span
                          className="text-[11px] font-bold uppercase tracking-widest"
                          style={{ color: "var(--danger)" }}
                        >
                          Inactive
                        </span>
                      )}
                    </div>
                    <h3
                      className="text-lg font-semibold"
                      style={{
                        color: "var(--ink)",
                        fontFamily: "var(--font-heading)",
                      }}
                    >
                      {selectedSub.company_name}
                    </h3>
                    <p
                      className="text-sm mt-1"
                      style={{ color: "var(--muted)" }}
                    >
                      {selectedSub.trade ?? "—"}
                    </p>
                  </div>

                  <div
                    className="space-y-3 pt-4"
                    style={{ borderTop: "1px solid var(--border)" }}
                  >
                    <p
                      className="text-[10px] font-bold uppercase tracking-widest mb-1"
                      style={{ color: "var(--muted)" }}
                    >
                      Contact Details
                    </p>
                    {[
                      {
                        label: "Contact",
                        value: selectedSub.contact_name ?? "—",
                        isMono: false,
                      },
                      {
                        label: "Phone",
                        value: selectedSub.phone ?? "—",
                        isMono: true,
                      },
                      {
                        label: "Email",
                        value: selectedSub.email ?? "—",
                        isMono: false,
                      },
                    ].map(({ label, value, isMono }) => (
                      <div
                        key={label}
                        className="flex justify-between items-center gap-3 text-[13px]"
                      >
                        <span
                          className="flex-shrink-0"
                          style={{ color: "var(--muted)" }}
                        >
                          {label}
                        </span>
                        <span
                          className={cn(
                            "text-right truncate",
                            isMono && "font-mono tnum",
                          )}
                          style={{ color: "var(--ink)", fontWeight: 500 }}
                        >
                          {value}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div
                    className="p-4 rounded-xl"
                    style={{
                      backgroundColor: "var(--surface-2)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    <p
                      className="text-[10px] font-bold uppercase tracking-widest mb-3"
                      style={{ color: "var(--muted)" }}
                    >
                      CIS Details
                    </p>
                    {[
                      {
                        label: "UTR Number",
                        value: selectedSub.utr_number ?? "—",
                      },
                      {
                        label: "CIS Status",
                        value: selectedSub.cis_status
                          .replace(/_/g, " ")
                          .toUpperCase(),
                      },
                      {
                        label: "Verification No",
                        value: selectedSub.cis_verification_number ?? "—",
                      },
                      {
                        label: "Deduction Rate",
                        value: `${selectedSub.cis_deduction_rate}%`,
                      },
                    ].map(({ label, value }) => (
                      <div
                        key={label}
                        className="flex justify-between text-[13px] mb-2 last:mb-0"
                      >
                        <span style={{ color: "var(--muted)" }}>{label}</span>
                        <span
                          className="font-mono tnum font-semibold"
                          style={{ color: "var(--ink)" }}
                        >
                          {value}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2">
                    <p
                      className="text-[10px] font-bold uppercase tracking-widest mb-3"
                      style={{ color: "var(--muted)" }}
                    >
                      Compliance & Documents
                    </p>
                    {[
                      {
                        label: "ECS / JIB Gold Card",
                        expiry: selectedSub.ecs_card_expiry,
                      },
                      {
                        label: "Public Liability",
                        expiry: selectedSub.public_liability_expiry,
                      },
                    ].map(({ label, expiry }) => {
                      const days = daysUntil(expiry);
                      const isExpiring =
                        days !== null && days <= 30 && days > 0;
                      const isExpired = days !== null && days <= 0;
                      return (
                        <div
                          key={label}
                          className="flex justify-between items-center py-2.5 text-[13px]"
                          style={{ borderBottom: "1px solid var(--surface-2)" }}
                        >
                          <span style={{ color: "var(--ink-2)" }}>{label}</span>
                          <span
                            className="font-mono tnum text-xs font-semibold"
                            style={{
                              color: isExpired
                                ? "var(--danger)"
                                : isExpiring
                                  ? "var(--warning)"
                                  : expiry
                                    ? "#2a6e45"
                                    : "var(--muted-2)",
                            }}
                          >
                            {expiry ? formatDate(expiry) : "—"}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {getDocWarnings(selectedSub).length > 0 && (
                    <div
                      className="p-3 rounded-lg space-y-2 mt-2"
                      style={{
                        backgroundColor: "rgba(178,58,38,0.05)",
                        border: "1px solid rgba(178,58,38,0.2)",
                      }}
                    >
                      {getDocWarnings(selectedSub).map((w) => (
                        <div
                          key={w}
                          className="flex items-center gap-2 text-[13px] font-medium"
                          style={{ color: "var(--danger)" }}
                        >
                          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                          {w}
                        </div>
                      ))}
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
          title={editingId ? "Edit Subcontractor" : "Add Subcontractor"}
        >
          <div className="space-y-5">
            <Field label="Company Name" required>
              <Input
                value={form.company_name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, company_name: e.target.value }))
                }
                placeholder="e.g. Voltcraft Testing Ltd"
              />
              {errors.company_name && (
                <p
                  className="mt-1 text-xs font-medium"
                  style={{ color: "var(--danger)" }}
                >
                  {errors.company_name}
                </p>
              )}
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Contact Name">
                <Input
                  value={form.contact_name}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, contact_name: e.target.value }))
                  }
                  placeholder="e.g. Mike Smith"
                />
              </Field>
              <Field label="Trade">
                <Input
                  value={form.trade}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, trade: e.target.value }))
                  }
                  placeholder="e.g. HV Switching, Fire Alarms, EV Charging"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Phone">
                <Input
                  className="font-mono"
                  type="tel"
                  value={form.phone}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, phone: e.target.value }))
                  }
                  placeholder="07700 900000"
                />
              </Field>
              <Field label="Email">
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, email: e.target.value }))
                  }
                  placeholder="mike@smith.co.uk"
                />
              </Field>
            </div>
            <div
              className="p-4 rounded-xl"
              style={{
                backgroundColor: "var(--surface-2)",
                border: "1px solid var(--border)",
              }}
            >
              <div
                className="text-[10px] font-bold uppercase tracking-widest mb-4"
                style={{ color: "var(--muted)" }}
              >
                CIS Details
              </div>
              <div className="grid grid-cols-2 gap-4">
                <Field label="UTR Number" error={errors.utr_number}>
                  <Input
                    className="font-mono"
                    value={form.utr_number}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, utr_number: e.target.value }))
                    }
                    placeholder="10 digits (e.g. 1234567890)"
                  />
                </Field>
                <Field label="CIS Status">
                  <Select
                    value={form.cis_status}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        cis_status: e.target.value as CISStatus,
                      }))
                    }
                  >
                    {CIS_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {CIS_LABELS[s]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="HMRC Verification Number">
                  <Input
                    className="font-mono"
                    value={form.cis_verification_number}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        cis_verification_number: e.target.value,
                      }))
                    }
                    placeholder="e.g. V1000000001"
                  />
                </Field>
                <Field label="CIS Verified Date">
                  <Input
                    className="font-mono"
                    type="date"
                    value={form.cis_verified_at}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        cis_verified_at: e.target.value,
                      }))
                    }
                  />
                </Field>
              </div>
            </div>
            <div>
              <div
                className="text-[10px] font-bold uppercase tracking-widest mb-4 mt-2"
                style={{ color: "var(--muted)" }}
              >
                Electrical Qualifications & Compliance Dates
              </div>
              <div className="grid grid-cols-2 gap-4">
                <Field label="ECS / JIB Card No">
                  <Input
                    className="font-mono"
                    value={form.ecs_card_number}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        ecs_card_number: e.target.value,
                      }))
                    }
                    placeholder="ECS-GB-884120"
                  />
                </Field>
                <Field label="ECS Card Expiry">
                  <Input
                    className="font-mono"
                    type="date"
                    value={form.ecs_card_expiry}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        ecs_card_expiry: e.target.value,
                      }))
                    }
                  />
                </Field>
                <Field label="Testing Qualification">
                  <Input
                    value={form.testing_qual}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        testing_qual: e.target.value,
                      }))
                    }
                    placeholder="e.g. C&G 2391-52"
                  />
                </Field>
                <Field label="PL Insurance Expiry">
                  <Input
                    className="font-mono"
                    type="date"
                    value={form.public_liability_expiry}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        public_liability_expiry: e.target.value,
                      }))
                    }
                  />
                </Field>
                <Field label="Scheme Membership">
                  <Select
                    value={form.scheme_membership}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        scheme_membership: e.target.value,
                      }))
                    }
                  >
                    <option value="">None / Unregistered</option>
                    <option value="NICEIC">NICEIC</option>
                    <option value="NAPIT">NAPIT</option>
                    <option value="ELECSA">ELECSA</option>
                    <option value="SELECT">SELECT (Scotland)</option>
                    <option value="MCS">MCS (Solar PV / Battery)</option>
                    <option value="BAFE">BAFE (Fire & Life Safety)</option>
                    <option value="BESCA">BESCA / Other</option>
                  </Select>
                </Field>
                <Field label="Scheme Reg Number">
                  <Input
                    className="font-mono"
                    value={form.scheme_number}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        scheme_number: e.target.value,
                      }))
                    }
                    placeholder="e.g. NIC-049281"
                  />
                </Field>
              </div>
              <label className="mt-3 flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.eighteenth_edition}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      eighteenth_edition: e.target.checked,
                    }))
                  }
                />
                <span>BS 7671 18th Edition (C&G 2382-22) Qualified</span>
              </label>
            </div>
            <Field label="Notes">
              <Textarea
                value={form.notes}
                onChange={(e) =>
                  setForm((f) => ({ ...f, notes: e.target.value }))
                }
                placeholder="Any relevant notes..."
                rows={3}
              />
            </Field>
            <div className="flex gap-3 pt-4 border-t border-[var(--border)]">
              <Btn
                className="flex-1 justify-center"
                onClick={handleSubmit}
                disabled={saving}
              >
                {saving
                  ? editingId
                    ? "Saving…"
                    : "Adding…"
                  : editingId
                    ? "Save Changes"
                    : "Add Subcontractor"}
              </Btn>
              <Btn variant="ghost" onClick={() => setShowModal(false)}>
                Cancel
              </Btn>
            </div>
          </div>
        </Modal>
      </div>
  );
}
