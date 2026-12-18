import { useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Plus,
  ShieldCheck,
  Trash2,
  Pencil,
} from "lucide-react";
import { Panel } from "../components/ui/Panel";
import { StatCard } from "../components/ui/StatCard";
import { Btn } from "../components/ui/Btn";
import { Modal, Field, Input, Select, Textarea } from "../components/ui/Modal";
import { useApp } from "../store/AppContext";
import { useRole, isAtLeast } from "../hooks/useRole";
import {
  createScheduleEntry,
  updateScheduleEntry,
  deleteScheduleEntry,
} from "@workspace/api-client-react";
import type { ScheduleEntry } from "../types";
import { toScheduleEntry } from "../lib/apiTransforms";
import { daysUntil, formatDate } from "../lib/utils";
import { toast } from "sonner";
import { useConfirm } from "../components/ui/ConfirmDialog";

function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function entryDateRange(e: ScheduleEntry): { start: string; end: string } {
  const s = toLocalDateStr(new Date(e.start_datetime));
  const endD = new Date(e.end_datetime || e.start_datetime);
  const eStr = toLocalDateStr(endD);
  return { start: s, end: eStr >= s ? eStr : s };
}

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const TYPE_COLORS: Record<string, string> = {
  site_work: "var(--accent)",
  testing_commissioning: "#15803d",
  delivery: "#7c3aed",
  inspection: "#eab308",
  meeting: "#7c3aed",
  other: "#71717a",
};

type EntryType =
  | "site_work"
  | "testing_commissioning"
  | "delivery"
  | "inspection"
  | "meeting"
  | "other";

const createEmptyForm = () => {
  const d = toLocalDateStr(new Date());
  return {
    title: "",
    job_id: "",
    type: "site_work" as EntryType,
    date: d,
    end_date: d,
    time: "07:00",
    end_time: "17:00",
    engineer_count: "1",
    lead_electrician: "",
    equipment_assigned: "",
    notes: "",
  };
};

export function SchedulePage() {
  const confirm = useConfirm();
  const { state, dispatch } = useApp();
  const { schedule, jobs, equipment, certificates } = state;
  const role = useRole();
  const canManage = isAtLeast(role, "manager");

  const [currentDate, setCurrentDate] = useState(new Date());
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(createEmptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  function getWeekBounds(date: Date) {
    const mon = new Date(date);
    const day = mon.getDay();
    mon.setDate(mon.getDate() - day + (day === 0 ? -6 : 1));
    mon.setHours(0, 0, 0, 0);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    sun.setHours(23, 59, 59, 999);
    return { start: mon, end: sun };
  }

  function getWeekDays(date: Date): Date[] {
    const { start } = getWeekBounds(date);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }

  const weekDays = getWeekDays(currentDate);
  const today = toLocalDateStr(new Date());
  const { start, end } = getWeekBounds(currentDate);
  const startDateStr = toLocalDateStr(start);
  const endDateStr = toLocalDateStr(end);

  const weekEntries = schedule.filter((e) => {
    const { start: es, end: ee } = entryDateRange(e);
    return ee >= startDateStr && es <= endDateStr;
  });

  // Detect same-day double-booked lead electricians & expired test gear calibration.
  const warnings: string[] = [];
  for (const day of weekDays) {
    const dayStr = toLocalDateStr(day);
    const leadsSeen = new Map<string, string>();
    for (const e of weekEntries) {
      const r = entryDateRange(e);
      if (dayStr < r.start || dayStr > r.end) continue;
      const lead = (e.lead_electrician ?? "").trim();
      if (lead) {
        const key = lead.toLowerCase();
        if (leadsSeen.has(key)) {
          warnings.push(
            `${dayStr}: ${lead} double-booked (${leadsSeen.get(key)} & ${e.title})`,
          );
        } else {
          leadsSeen.set(key, e.title);
        }
      }
      if (e.equipment_assigned) {
        const eqText = e.equipment_assigned.toLowerCase();
        const expiredGear = equipment.find((eq) => {
          const cal = daysUntil(eq.calibration_due);
          return (
            cal !== null &&
            cal <= 0 &&
            (eqText.includes(eq.name.toLowerCase()) ||
              (eq.serial_number &&
                eqText.includes(eq.serial_number.toLowerCase())))
          );
        });
        if (expiredGear) {
          warnings.push(
            `${dayStr}: "${e.title}" assigns ${expiredGear.name} whose calibration has expired`,
          );
        }
      }
    }
  }

  const upcomingCertRenewals = certificates.filter((c) => {
    const d = daysUntil(c.next_inspection_date);
    return d !== null && d >= -30 && d <= 30;
  });

  const totalCrews = weekEntries.reduce((s, e) => s + e.engineer_count, 0);
  const uniqueJobs = new Set(
    weekEntries.filter((e) => e.job_id).map((e) => e.job_id),
  ).size;

  function prevWeek() {
    const d = new Date(currentDate);
    d.setDate(d.getDate() - 7);
    setCurrentDate(d);
  }

  function nextWeek() {
    const d = new Date(currentDate);
    d.setDate(d.getDate() + 7);
    setCurrentDate(d);
  }

  const weekLabel = `${start.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} – ${end.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;

  function openNew() {
    setEditingId(null);
    setForm(createEmptyForm());
    setErrors({});
    setShowModal(true);
  }

  function openEdit(entry: ScheduleEntry) {
    setEditingId(entry.id);
    const d = new Date(entry.start_datetime);
    const dEnd = new Date(entry.end_datetime);
    setForm({
      title: entry.title,
      job_id: entry.job_id ?? "",
      type: entry.type as EntryType,
      date: toLocalDateStr(d),
      end_date: toLocalDateStr(dEnd),
      time: d.toTimeString().slice(0, 5),
      end_time: dEnd.toTimeString().slice(0, 5),
      engineer_count: String(entry.engineer_count),
      lead_electrician: entry.lead_electrician ?? "",
      equipment_assigned: entry.equipment_assigned ?? "",
      notes: entry.notes ?? "",
    });
    setErrors({});
    setShowModal(true);
  }

  function validate() {
    const e: Record<string, string> = {};
    if (!form.title.trim()) e.title = "Title is required";
    return e;
  }

  async function handleSubmit() {
    const e = validate();
    if (Object.keys(e).length) {
      setErrors(e);
      return;
    }
    const endDateVal =
      form.end_date && form.end_date >= form.date ? form.end_date : form.date;
    setSaving(true);
    try {
      if (editingId) {
        const result = await updateScheduleEntry(editingId, {
          jobId: form.job_id || undefined,
          title: form.title.trim(),
          startDatetime: new Date(`${form.date}T${form.time}:00`).toISOString(),
          endDatetime: new Date(
            `${endDateVal}T${form.end_time}:00`,
          ).toISOString(),
          engineerCount: parseInt(form.engineer_count) || 1,
          leadElectrician: form.lead_electrician || undefined,
          equipmentAssigned: form.equipment_assigned || undefined,
          notes: form.notes || undefined,
          type: form.type,
        });
        dispatch({
          type: "UPDATE_SCHEDULE",
          id: editingId,
          updates: toScheduleEntry(result),
        });
        setShowModal(false);
        toast.success("Schedule entry updated");
      } else {
        const result = await createScheduleEntry({
          jobId: form.job_id || undefined,
          title: form.title.trim(),
          startDatetime: new Date(`${form.date}T${form.time}:00`).toISOString(),
          endDatetime: new Date(
            `${endDateVal}T${form.end_time}:00`,
          ).toISOString(),
          engineerCount: parseInt(form.engineer_count) || 1,
          leadElectrician: form.lead_electrician || undefined,
          equipmentAssigned: form.equipment_assigned || undefined,
          notes: form.notes || undefined,
          type: form.type,
        });
        dispatch({ type: "ADD_SCHEDULE", entry: toScheduleEntry(result) });
        setShowModal(false);
        toast.success("Schedule entry added");
      }
    } catch {
      toast.error(
        editingId ? "Failed to update entry" : "Failed to add schedule entry",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string, title: string) {
    const ok = await confirm(`Delete "${title}"?`);
    if (!ok) return;
    try {
      await deleteScheduleEntry(id);
      dispatch({ type: "REMOVE_SCHEDULE", id });
      toast.success("Entry deleted");
    } catch {
      toast.error("Failed to delete entry");
    }
  }

  return (
    <div className="max-w-[1600px] mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1
            className="text-xl font-semibold"
            style={{
              color: "var(--ink)",
              fontFamily: "var(--font-heading)",
            }}
          >
            Schedule
          </h1>
          <p className="text-sm mt-0.5" style={{ color: "var(--muted)" }}>
            Engineers, testing &amp; fleet allocation
          </p>
        </div>
        {canManage && (
          <Btn onClick={openNew}>
            <Plus className="w-4 h-4" /> Add Entry
          </Btn>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          label="Weekly Entries"
          value={weekEntries.length}
          sub="Total scheduled items"
        />
        <StatCard
          label="Engineers Scheduled"
          value={totalCrews}
          sub="Total engineer shifts"
          accent
        />
        <StatCard
          label="Active Sites"
          value={uniqueJobs}
          sub="Unique jobs this week"
        />
      </div>

      {warnings.length > 0 && (
        <div
          className="p-3 border text-xs space-y-1"
          style={{
            backgroundColor: "var(--danger-bg)",
            borderColor: "var(--danger)",
            color: "var(--danger-ink)",
          }}
        >
          <div className="font-bold uppercase flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" />
            Scheduling & Calibration Conflicts ({warnings.length})
          </div>
          {warnings.slice(0, 4).map((w, i) => (
            <div key={i}>• {w}</div>
          ))}
        </div>
      )}

      {upcomingCertRenewals.length > 0 && (
        <div
          className="p-3 border text-xs flex flex-wrap items-center justify-between gap-2"
          style={{
            backgroundColor: "var(--warning-bg)",
            borderColor: "var(--warning)",
            color: "var(--warning-ink)",
          }}
        >
          <span className="flex items-center gap-1.5 font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            {upcomingCertRenewals.length} certificate re-inspection
            {upcomingCertRenewals.length === 1 ? "" : "s"} due (±30 days):{" "}
            {upcomingCertRenewals
              .slice(0, 3)
              .map(
                (c) =>
                  `${c.cert_number} (${formatDate(c.next_inspection_date)})`,
              )
              .join(", ")}
          </span>
        </div>
      )}

      <Panel
        title="Weekly Overview"
        noPad
        actions={
          <div className="flex items-center gap-2">
            <button
              onClick={prevWeek}
              aria-label="Previous week"
              className="p-2 sm:p-1.5 rounded-md hover:bg-[var(--surface-3)] transition-colors"
              style={{ color: "var(--muted)" }}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span
              className="text-sm font-medium font-mono tnum"
              style={{ color: "var(--ink)" }}
            >
              {weekLabel}
            </span>
            <button
              onClick={nextWeek}
              aria-label="Next week"
              className="p-2 sm:p-1.5 rounded-md hover:bg-[var(--surface-3)] transition-colors"
              style={{ color: "var(--muted)" }}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              onClick={() => setCurrentDate(new Date())}
              className="ml-1 px-2.5 py-1 text-xs rounded-md transition-colors hover:bg-[var(--surface-2)]"
              style={{
                backgroundColor: "var(--surface-2)",
                color: "var(--muted-2)",
                border: "1px solid var(--border)",
                fontFamily: "var(--font-heading)",
                fontWeight: 600,
              }}
            >
              TODAY
            </button>
          </div>
        }
      >
        <div className="flex flex-col">
          {/* 7-day mini calendar — scrolls horizontally on narrow screens */}
          <div className="overflow-x-auto">
            <div
              className="grid min-w-[480px]"
              style={{
                gridTemplateColumns: "72px repeat(7, 1fr)",
                backgroundColor: "var(--surface)",
                borderBottom: "1px solid var(--border)",
              }}
            >
              <div className="p-2" />
              {weekDays.map((day, i) => {
                const dateStr = toLocalDateStr(day);
                const isToday = dateStr === today;
                const dayEntries = weekEntries.filter((e) => {
                  const r = entryDateRange(e);
                  return dateStr >= r.start && dateStr <= r.end;
                });
                return (
                  <div
                    key={i}
                    className="p-2 text-center"
                    style={{
                      borderLeft: "1px solid var(--border)",
                      backgroundColor: isToday
                        ? "var(--accent-bg)"
                        : "transparent",
                    }}
                  >
                    <div
                      className="text-xs uppercase font-bold"
                      style={{
                        color: isToday ? "var(--accent)" : "var(--muted)",
                        fontFamily: "var(--font-heading)",
                      }}
                    >
                      {DAY_LABELS[i]}
                    </div>
                    <div
                      className="text-lg font-bold font-mono tnum"
                      style={{
                        color: isToday ? "var(--accent)" : "var(--ink)",
                      }}
                    >
                      {day.getDate()}
                    </div>
                    {dayEntries.length > 0 && (
                      <div className="flex justify-center mt-1">
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{
                            backgroundColor: isToday
                              ? "var(--accent)"
                              : "var(--muted)",
                          }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="divide-y" style={{ borderColor: "var(--border)" }}>
            {weekDays.map((day, dayIdx) => {
              const dateStr = toLocalDateStr(day);
              const dayEntries = weekEntries.filter((e) => {
                const r = entryDateRange(e);
                return dateStr >= r.start && dateStr <= r.end;
              });
              if (dayEntries.length === 0 && dateStr !== today) return null;

              return (
                <div
                  key={dayIdx}
                  className="grid"
                  style={{ gridTemplateColumns: "72px 1fr" }}
                >
                  <div
                    className="p-4 flex flex-col items-end justify-start"
                    style={{
                      borderRight: "1px solid var(--border)",
                      backgroundColor: "var(--surface)",
                    }}
                  >
                    <span
                      className="text-xs font-bold uppercase"
                      style={{
                        color:
                          dateStr === today ? "var(--accent)" : "var(--muted)",
                        fontFamily: "var(--font-heading)",
                      }}
                    >
                      {DAY_LABELS[dayIdx % 7]}
                    </span>
                    <span
                      className="text-sm font-mono tnum mt-0.5"
                      style={{
                        color:
                          dateStr === today ? "var(--accent)" : "var(--ink)",
                      }}
                    >
                      {day.getDate()}
                    </span>
                  </div>
                  <div className="p-3 space-y-2 bg-white">
                    {dayEntries.length === 0 ? (
                      <div
                        className="text-xs py-3 text-center italic"
                        style={{ color: "var(--muted-2)" }}
                      >
                        No scheduled entries
                      </div>
                    ) : (
                      dayEntries.map((entry) => (
                        <div
                          key={entry.id}
                          className="flex items-start gap-3 sm:gap-4 p-4 sm:p-3.5 rounded-lg transition-colors hover:bg-[var(--surface)] group"
                          style={{
                            border: "1px solid var(--border)",
                            borderLeft: `3px solid ${TYPE_COLORS[entry.type] ?? "var(--muted)"}`,
                          }}
                        >
                          <div
                            className="text-sm font-bold font-mono tnum flex-shrink-0 mt-0.5"
                            style={{ color: "var(--ink)" }}
                          >
                            {new Date(entry.start_datetime).toLocaleTimeString(
                              "en-GB",
                              { hour: "2-digit", minute: "2-digit" },
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1.5">
                              <div
                                className="text-sm font-semibold truncate"
                                style={{ color: "var(--ink)" }}
                              >
                                {entry.title}
                              </div>
                              <span
                                className="text-[10px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded hidden sm:inline"
                                style={{
                                  backgroundColor: "rgba(27,94,120,0.1)",
                                  color: "var(--accent)",
                                }}
                              >
                                {entry.type.replace("_", " ")}
                              </span>
                            </div>
                            <div
                              className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs"
                              style={{ color: "var(--muted)" }}
                            >
                              {entry.job && (
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="font-mono tnum font-medium"
                                    style={{ color: "var(--ink-2)" }}
                                  >
                                    {entry.job.job_number}
                                  </span>
                                  {entry.job.client?.company_name && (
                                    <span
                                      className="px-1.5 py-0.5 rounded text-[10px] uppercase font-bold tracking-wider hidden sm:inline"
                                      style={{
                                        backgroundColor: "var(--surface-3)",
                                        color: "var(--ink-2)",
                                      }}
                                    >
                                      {entry.job.client.company_name}
                                    </span>
                                  )}
                                </div>
                              )}
                              {entry.engineer_count > 0 && (
                                <div className="flex items-center gap-1">
                                  <span
                                    className="font-mono tnum font-medium"
                                    style={{ color: "var(--ink-2)" }}
                                  >
                                    {entry.engineer_count}
                                  </span>{" "}
                                  {entry.engineer_count === 1
                                    ? "engineer"
                                    : "engineers"}
                                </div>
                              )}
                              {entry.lead_electrician && (
                                <div className="hidden sm:block">
                                  Lead:{" "}
                                  <span
                                    className="font-medium"
                                    style={{ color: "var(--ink-2)" }}
                                  >
                                    {entry.lead_electrician}
                                  </span>
                                </div>
                              )}
                              {entry.equipment_assigned && (
                                <div className="hidden sm:block">
                                  Gear:{" "}
                                  <span
                                    className="font-medium"
                                    style={{ color: "var(--ink-2)" }}
                                  >
                                    {entry.equipment_assigned}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                          {canManage && (
                            <>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEdit(entry);
                                }}
                                aria-label="Edit schedule entry"
                                className="flex-shrink-0 p-2 sm:p-1 rounded sm:opacity-0 sm:group-hover:opacity-100 transition-opacity hover:bg-[var(--surface-2)]"
                                style={{ color: "var(--muted)" }}
                              >
                                <Pencil className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDelete(entry.id, entry.title);
                                }}
                                aria-label="Delete schedule entry"
                                className="flex-shrink-0 p-2 sm:p-1 rounded sm:opacity-0 sm:group-hover:opacity-100 transition-opacity hover:bg-red-50"
                                style={{ color: "var(--danger)" }}
                              >
                                <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Panel>

      <div className="flex items-center justify-center gap-6 py-4">
        {Object.entries(TYPE_COLORS).map(([type, color]) => (
          <div
            key={type}
            className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            <span
              className="w-2.5 h-2.5 rounded-sm"
              style={{ backgroundColor: color }}
            />
            <span style={{ color: "var(--muted)" }}>
              {type.replace("_", " ")}
            </span>
          </div>
        ))}
      </div>

      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title={editingId ? "Edit Schedule Entry" : "Add Schedule Entry"}
      >
        <div className="space-y-4">
          <Field label="Title" required>
            <Input
              value={form.title}
              onChange={(e) =>
                setForm((f) => ({ ...f, title: e.target.value }))
              }
              placeholder="e.g. Second fix lighting & DB termination"
            />
            {errors.title && (
              <p className="mt-1 text-xs" style={{ color: "var(--danger)" }}>
                {errors.title}
              </p>
            )}
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Type">
              <Select
                value={form.type}
                onChange={(e) =>
                  setForm((f) => ({ ...f, type: e.target.value as EntryType }))
                }
              >
                {Object.keys(TYPE_COLORS).map((t) => (
                  <option key={t} value={t}>
                    {t
                      .replace("_", " ")
                      .replace(/\b\w/g, (c) => c.toUpperCase())}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Related Job">
              <Select
                value={form.job_id}
                onChange={(e) =>
                  setForm((f) => ({ ...f, job_id: e.target.value }))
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
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="Start Date">
              <Input
                type="date"
                value={form.date}
                onChange={(e) => {
                  const next = e.target.value;
                  setForm((f) => ({
                    ...f,
                    date: next,
                    end_date: f.end_date < next ? next : f.end_date,
                  }));
                }}
                className="font-mono tnum"
              />
            </Field>
            <Field label="End Date">
              <Input
                type="date"
                value={form.end_date}
                min={form.date}
                onChange={(e) =>
                  setForm((f) => ({ ...f, end_date: e.target.value }))
                }
                className="font-mono tnum"
              />
            </Field>
            <Field label="Start Time">
              <Input
                type="time"
                value={form.time}
                onChange={(e) =>
                  setForm((f) => ({ ...f, time: e.target.value }))
                }
                className="font-mono tnum"
              />
            </Field>
            <Field label="End Time">
              <Input
                type="time"
                value={form.end_time}
                onChange={(e) =>
                  setForm((f) => ({ ...f, end_time: e.target.value }))
                }
                className="font-mono tnum"
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Engineers">
              <Input
                type="number"
                value={form.engineer_count}
                onChange={(e) =>
                  setForm((f) => ({ ...f, engineer_count: e.target.value }))
                }
                min="1"
                className="font-mono tnum"
              />
            </Field>
            <Field label="Lead Electrician">
              <Input
                value={form.lead_electrician}
                onChange={(e) =>
                  setForm((f) => ({ ...f, lead_electrician: e.target.value }))
                }
                placeholder="e.g. Ben Mercer"
              />
            </Field>
          </div>
          <Field label="Test Gear & Van Assigned">
            <Input
              value={form.equipment_assigned}
              onChange={(e) =>
                setForm((f) => ({ ...f, equipment_assigned: e.target.value }))
              }
              placeholder="e.g. Megger MFT1741+, Van BV72 ELC"
            />
          </Field>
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
          <div className="flex gap-3 pt-2">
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
                  : "Add to Schedule"}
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
