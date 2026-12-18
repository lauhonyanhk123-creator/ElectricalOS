import { useState } from "react";
import { ChevronRight, Plus, Trash2 } from "lucide-react";
import { Btn } from "../../components/ui/Btn";
import { Field, Input, Modal, Textarea } from "../../components/ui/Modal";
import { Panel } from "../../components/ui/Panel";
import type { RateBookEntry } from "../../types";
import { useRateBookData } from "./useRateBookData";

export interface RateBookDraft {
  category: string;
  description: string;
  unit: string;
  labourRate: number;
  materialRate: number;
  equipmentRate: number;
  notes?: string;
}

export function RateBookTab({
  rateBook,
  onCreateRate,
  onUpdateRate,
  onDeleteRate,
}: {
  rateBook: RateBookEntry[];
  onCreateRate?: (draft: RateBookDraft) => Promise<void> | void;
  onUpdateRate?: (id: string, draft: RateBookDraft) => Promise<void> | void;
  onDeleteRate?: (id: string) => Promise<void> | void;
}) {
  const [rateCategory, setRateCategory] = useState("all");
  const { categories, filteredRates, categoryGroups } = useRateBookData(
    rateBook,
    rateCategory,
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RateBookEntry | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    category: "Power & Circuits",
    description: "",
    unit: "No",
    labourRate: "0",
    materialRate: "0",
    equipmentRate: "0",
    notes: "",
  });

  function openNew() {
    setEditing(null);
    setForm({
      category: rateCategory !== "all" ? rateCategory : "Power & Circuits",
      description: "",
      unit: "No",
      labourRate: "0",
      materialRate: "0",
      equipmentRate: "0",
      notes: "",
    });
    setModalOpen(true);
  }

  function openEdit(r: RateBookEntry) {
    setEditing(r);
    setForm({
      category: r.category,
      description: r.description,
      unit: r.unit,
      labourRate: String(r.labour_rate),
      materialRate: String(r.material_rate),
      equipmentRate: String(r.equipment_rate),
      notes: r.notes ?? "",
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (
      !form.category.trim() ||
      !form.description.trim() ||
      !form.unit.trim()
    ) {
      return;
    }
    const payload: RateBookDraft = {
      category: form.category.trim(),
      description: form.description.trim(),
      unit: form.unit.trim(),
      labourRate: Math.max(0, Number(form.labourRate) || 0),
      materialRate: Math.max(0, Number(form.materialRate) || 0),
      equipmentRate: Math.max(0, Number(form.equipmentRate) || 0),
      notes: form.notes.trim() || undefined,
    };
    setSaving(true);
    try {
      if (editing && onUpdateRate) {
        await onUpdateRate(editing.id, payload);
      } else if (!editing && onCreateRate) {
        await onCreateRate(payload);
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!editing || !onDeleteRate) return;
    setSaving(true);
    try {
      await onDeleteRate(editing.id);
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  }

  const totalPreview = (
    Math.max(0, Number(form.labourRate) || 0) +
    Math.max(0, Number(form.materialRate) || 0) +
    Math.max(0, Number(form.equipmentRate) || 0)
  ).toFixed(2);

  return (
    <div className="space-y-6">
      <div
        className="flex flex-wrap items-center justify-between gap-3 p-4 el-shadow"
        style={{
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
        }}
      >
        <div className="flex items-center gap-3">
          <span
            className="text-sm font-medium"
            style={{ color: "var(--ink-2)" }}
          >
            Category:
          </span>
          <select
            value={rateCategory}
            onChange={(e) => setRateCategory(e.target.value)}
            className="py-1.5 px-3 text-sm font-medium focus:outline-none"
            style={{
              backgroundColor: "var(--surface-2)",
              border: "1px solid var(--border)",
              color: "var(--ink)",
            }}
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c === "all" ? "All Categories" : c}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs font-mono" style={{ color: "var(--muted)" }}>
            {filteredRates.length} rates
          </span>
          {onCreateRate && (
            <Btn size="sm" onClick={openNew}>
              <Plus className="w-3.5 h-3.5" /> Add Rate
            </Btn>
          )}
        </div>
      </div>

      <div className="space-y-6">
        {categoryGroups.map(({ category, rates, avgTotal }) => (
          <Panel
            key={category}
            noPad
            title={category}
            actions={
              <span
                className="text-xs font-mono px-2 py-1 "
                style={{
                  backgroundColor: "var(--surface-2)",
                  color: "var(--ink-2)",
                }}
              >
                Avg £{avgTotal.toFixed(2)}/unit
              </span>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr
                    style={{
                      borderBottom: "1px solid var(--border)",
                      backgroundColor: "var(--surface)",
                    }}
                  >
                    <th
                      className="py-2.5 px-4 text-[10px] font-bold uppercase tracking-widest"
                      style={{ color: "var(--muted)" }}
                    >
                      Description
                    </th>
                    <th
                      className="py-2.5 px-4 text-[10px] font-bold uppercase tracking-widest"
                      style={{ color: "var(--muted)" }}
                    >
                      Unit
                    </th>
                    <th
                      className="py-2.5 px-4 text-[10px] font-bold uppercase tracking-widest text-right"
                      style={{ color: "var(--muted)" }}
                    >
                      Labour
                    </th>
                    <th
                      className="py-2.5 px-4 text-[10px] font-bold uppercase tracking-widest text-right"
                      style={{ color: "var(--muted)" }}
                    >
                      Material
                    </th>
                    <th
                      className="py-2.5 px-4 text-[10px] font-bold uppercase tracking-widest text-right"
                      style={{ color: "var(--muted)" }}
                    >
                      Equipment
                    </th>
                    <th
                      className="py-2.5 px-4 text-[10px] font-bold uppercase tracking-widest text-right"
                      style={{ color: "var(--muted)" }}
                    >
                      Total
                    </th>
                    <th className="py-2.5 px-2 w-8"></th>
                  </tr>
                </thead>
                <tbody>
                  {rates.map((r, i) => (
                    <tr
                      key={r.id}
                      onClick={() =>
                        onUpdateRate || onDeleteRate ? openEdit(r) : undefined
                      }
                      className="transition-colors hover:bg-[var(--surface-2)] group cursor-pointer"
                      style={{
                        borderBottom:
                          i < rates.length - 1
                            ? "1px solid var(--surface-3)"
                            : "none",
                      }}
                    >
                      <td className="py-3 px-4">
                        <div
                          className="text-sm font-medium"
                          style={{ color: "var(--ink)" }}
                        >
                          {r.description}
                        </div>
                        {r.notes && (
                          <div
                            className="text-xs mt-0.5"
                            style={{ color: "var(--muted)" }}
                          >
                            {r.notes}
                          </div>
                        )}
                      </td>
                      <td
                        className="py-3 px-4 text-sm font-mono"
                        style={{ color: "var(--muted)" }}
                      >
                        {r.unit}
                      </td>
                      <td
                        className="py-3 px-4 text-sm font-mono tnum text-right"
                        style={{ color: "var(--muted)" }}
                      >
                        £{r.labour_rate.toFixed(2)}
                      </td>
                      <td
                        className="py-3 px-4 text-sm font-mono tnum text-right"
                        style={{ color: "var(--muted)" }}
                      >
                        £{r.material_rate.toFixed(2)}
                      </td>
                      <td
                        className="py-3 px-4 text-sm font-mono tnum text-right"
                        style={{ color: "var(--muted)" }}
                      >
                        £{r.equipment_rate.toFixed(2)}
                      </td>
                      <td
                        className="py-3 px-4 text-sm font-mono tnum font-bold text-right"
                        style={{ color: "var(--ink)" }}
                      >
                        £{r.total_rate.toFixed(2)}
                      </td>
                      <td className="py-3 px-2 text-right">
                        <ChevronRight
                          strokeWidth={1.5}
                          className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity"
                          style={{ color: "var(--muted)" }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        ))}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit Rate Book Item" : "New Rate Book Item"}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Category" required>
              <Input
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                placeholder="Distribution Boards"
                required
              />
            </Field>
            <Field label="Unit" required>
              <Input
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                placeholder="No / Pt / m / Hr"
                required
              />
            </Field>
          </div>
          <Field label="Description" required>
            <Input
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
              placeholder="12-Way Dual-RCD / RCBO Consumer Unit Supply & Fit"
              required
            />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Labour (£)">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.labourRate}
                onChange={(e) =>
                  setForm({ ...form, labourRate: e.target.value })
                }
              />
            </Field>
            <Field label="Material (£)">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.materialRate}
                onChange={(e) =>
                  setForm({ ...form, materialRate: e.target.value })
                }
              />
            </Field>
            <Field label="Equipment (£)">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.equipmentRate}
                onChange={(e) =>
                  setForm({ ...form, equipmentRate: e.target.value })
                }
              />
            </Field>
          </div>
          <div
            className="px-3 py-2 text-xs flex items-center justify-between font-mono"
            style={{
              backgroundColor: "var(--surface-2)",
              border: "1px solid var(--border)",
            }}
          >
            <span style={{ color: "var(--muted)" }}>Total Rate Preview</span>
            <strong style={{ color: "var(--ink)" }}>
              £{totalPreview} / {form.unit || "unit"}
            </strong>
          </div>
          <Field label="Notes">
            <Textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="BS 7671 notes, assumptions, or exclusions..."
            />
          </Field>
          <div className="flex items-center justify-between pt-2">
            <div>
              {editing && onDeleteRate && (
                <Btn
                  type="button"
                  variant="danger"
                  size="sm"
                  disabled={saving}
                  onClick={handleDelete}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </Btn>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Btn
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
              >
                Cancel
              </Btn>
              <Btn type="submit" loading={saving}>
                {editing ? "Save Changes" : "Add Rate"}
              </Btn>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
