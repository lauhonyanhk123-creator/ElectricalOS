import { useState } from "react";
import {
  Plus,
  Download,
  X,
  ChevronRight,
  Trash2,
  Receipt,
  Search,
  Pencil,
} from "lucide-react";
import { useLocation } from "wouter";
import { pdf } from "@react-pdf/renderer";
import { InvoicePDF } from "../lib/pdf/InvoicePDF";
import { Panel } from "../components/ui/Panel";
import { StatCard } from "../components/ui/StatCard";
import { Badge } from "../components/ui/Badge";
import { Btn } from "../components/ui/Btn";
import { EmptyState } from "../components/ui/EmptyState";
import { Modal, Field, Input, Select, Textarea } from "../components/ui/Modal";
import { SearchInput } from "../components/ui/SearchInput";
import { cn, formatCurrency, formatDate, daysOverdue } from "../lib/utils";
import { useApp } from "../store/AppContext";
import {
  createInvoice,
  updateInvoice,
  deleteInvoice,
} from "@workspace/api-client-react";
import { toInvoice } from "../lib/apiTransforms";
import { toast } from "sonner";
import { useConfirm } from "../components/ui/ConfirmDialog";
import type { LineItem } from "../types";

const TABS = [
  { id: "all", label: "All" },
  { id: "draft", label: "Draft" },
  { id: "sent", label: "Sent" },
  { id: "overdue", label: "Overdue" },
  { id: "paid", label: "Paid" },
  { id: "credited", label: "Credited" },
];

function computeDueDate(issuedDate: string, termsStr?: string | null): string {
  const m = (termsStr ?? "").match(/\d+/);
  const days = m ? Math.min(365, Math.max(0, Number(m[0]))) : 30;
  const d = new Date(`${issuedDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return issuedDate;
  d.setDate(d.getDate() + days);
  return d.toISOString().split("T")[0];
}

const makeEmptyLine = (): LineItem => ({
  id: crypto.randomUUID(),
  description: "",
  quantity: 1,
  unit: "No",
  unit_price: 0,
  total: 0,
});

const createEmptyForm = (defaultVatRate = 0.2, paymentTerms = "30 days") => {
  const issued_date = new Date().toISOString().split("T")[0];
  return {
    kind: "client" as "client" | "subcontractor",
    client_id: "",
    subcontractor_id: "",
    job_id: "",
    subtotal: "",
    labour_amount: "",
    materials_amount: "0",
    vat_rate: defaultVatRate,
    reverse_charge: false,
    line_items: [] as LineItem[],
    notes: "",
    issued_date,
    due_date: computeDueDate(issued_date, paymentTerms),
  };
};

export function InvoicesPage() {
  const confirm = useConfirm();
  const { state, dispatch } = useApp();
  const { invoices, clients, jobs, subcontractors, rateBook, settings } = state;
  const [, navigate] = useLocation();

  const [tab, setTab] = useState("all");
  const [kindFilter, setKindFilter] = useState<
    "all" | "client" | "subcontractor"
  >("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(() =>
    createEmptyForm(settings.defaultVatRate ?? 0.2, settings.paymentTerms),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const filtered = invoices.filter((i) => {
    if (tab !== "all" && i.status !== tab) return false;
    if (kindFilter === "client" && i.subcontractor_id) return false;
    if (kindFilter === "subcontractor" && !i.subcontractor_id) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        i.invoice_number.toLowerCase().includes(q) ||
        (i.client?.company_name ?? "").toLowerCase().includes(q) ||
        (i.subcontractor_name ?? "").toLowerCase().includes(q) ||
        (i.job?.title ?? "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  const salesInvoices = invoices.filter((i) => !i.subcontractor_id);
  const totalOutstanding = salesInvoices
    .filter((i) => i.status === "sent" || i.status === "overdue")
    .reduce((s, i) => s + i.total_amount, 0);
  const totalPaid = salesInvoices
    .filter((i) => i.status === "paid")
    .reduce((s, i) => s + i.total_amount, 0);
  const overdueTotal = salesInvoices
    .filter((i) => i.status === "overdue")
    .reduce((s, i) => s + i.total_amount, 0);
  const selectedInv = selected ? invoices.find((i) => i.id === selected) : null;

  const lineItemsSubtotal =
    Math.round(form.line_items.reduce((s, li) => s + li.total, 0) * 100) / 100;
  const hasLineItems = form.line_items.length > 0;
  const labourNum = Math.max(0, parseFloat(form.labour_amount) || 0);
  const materialsNum = Math.max(0, parseFloat(form.materials_amount) || 0);
  const subtotal = hasLineItems
    ? lineItemsSubtotal
    : form.kind === "subcontractor" &&
        (form.labour_amount !== "" || parseFloat(form.materials_amount) > 0)
      ? Math.round((labourNum + materialsNum) * 100) / 100
      : Math.max(0, parseFloat(form.subtotal) || 0);
  const effectiveVatRate = form.reverse_charge ? 0 : form.vat_rate;
  const vatAmount = Math.round(subtotal * effectiveVatRate * 100) / 100;
  const total = Math.round((subtotal + vatAmount) * 100) / 100;
  const selectedSub =
    form.kind === "subcontractor"
      ? (subcontractors.find((s) => s.id === form.subcontractor_id) ?? null)
      : null;
  const cisPreview = selectedSub
    ? Math.round(
        (form.labour_amount !== ""
          ? labourNum
          : Math.max(0, subtotal - materialsNum)) *
          (selectedSub.cis_deduction_rate / 100) *
          100,
      ) / 100
    : 0;

  function openNew() {
    setEditingId(null);
    setForm(
      createEmptyForm(settings.defaultVatRate ?? 0.2, settings.paymentTerms),
    );
    setErrors({});
    setShowModal(true);
  }

  function openEdit(inv: (typeof invoices)[number]) {
    const inferredRate =
      inv.vat_rate != null
        ? inv.vat_rate
        : inv.subtotal > 0
          ? Math.round((inv.vat_amount / inv.subtotal) * 100) / 100
          : 0.2;
    const vatRate =
      inferredRate === 0 || inferredRate === 0.05 || inferredRate === 0.2
        ? inferredRate
        : 0.2;
    setEditingId(inv.id);
    setForm({
      kind: inv.subcontractor_id ? "subcontractor" : "client",
      client_id: inv.client_id ?? "",
      subcontractor_id: inv.subcontractor_id ?? "",
      job_id: inv.job_id ?? "",
      subtotal: String(inv.subtotal),
      labour_amount:
        inv.labour_amount != null
          ? String(inv.labour_amount)
          : String(inv.subtotal),
      materials_amount:
        inv.materials_amount != null ? String(inv.materials_amount) : "0",
      vat_rate: vatRate,
      reverse_charge: Boolean(inv.reverse_charge),
      line_items: inv.line_items ?? [],
      notes: inv.notes ?? "",
      issued_date: inv.issued_date,
      due_date: inv.due_date ?? inv.issued_date,
    });
    setErrors({});
    setShowModal(true);
  }

  function validate() {
    const e: Record<string, string> = {};
    if (form.kind === "client" && !form.client_id) {
      e.client_id = "Client is required";
    }
    if (form.kind === "subcontractor" && !form.subcontractor_id) {
      e.subcontractor_id = "Subcontractor is required";
    }
    if (subtotal <= 0) e.subtotal = "Amount must be greater than 0";
    return e;
  }

  function addRateBookLine(rateId: string) {
    const r = rateBook.find((item) => item.id === rateId);
    if (!r) return;
    const next: LineItem = {
      id: crypto.randomUUID(),
      description: r.description,
      quantity: 1,
      unit: r.unit,
      unit_price: r.total_rate,
      total: r.total_rate,
    };
    setForm((f) => ({ ...f, line_items: [...f.line_items, next] }));
  }

  function updateLineItem(
    id: string,
    field: keyof LineItem,
    value: string | number,
  ) {
    setForm((f) => ({
      ...f,
      line_items: f.line_items.map((li) => {
        if (li.id !== id) return li;
        const next = { ...li, [field]: value };
        next.total =
          Math.round(Number(next.quantity) * Number(next.unit_price) * 100) /
          100;
        return next;
      }),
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
      const validLines = form.line_items
        .filter((li) => li.description.trim())
        .map((li) => ({
          id: li.id,
          description: li.description.trim(),
          quantity: Number(li.quantity) || 1,
          unit: li.unit || "No",
          unitPrice: Number(li.unit_price) || 0,
        }));

      const payload: Record<string, unknown> = {
        clientId:
          form.kind === "client" ? form.client_id : form.client_id || undefined,
        subcontractorId:
          form.kind === "subcontractor" ? form.subcontractor_id : undefined,
        jobId: form.job_id || undefined,
        subtotal,
        labourAmount:
          form.kind === "subcontractor"
            ? form.labour_amount !== ""
              ? labourNum
              : Math.max(0, subtotal - materialsNum)
            : undefined,
        materialsAmount:
          form.kind === "subcontractor" ? materialsNum : undefined,
        vatRate: effectiveVatRate,
        reverseCharge: form.reverse_charge,
        lineItems: validLines.length > 0 ? validLines : undefined,
        issuedDate: form.issued_date,
        dueDate: form.due_date,
        notes: form.notes || undefined,
      };

      if (editingId) {
        const result = await updateInvoice(editingId, payload as any);
        dispatch({
          type: "UPDATE_INVOICE",
          id: editingId,
          updates: toInvoice(result),
        });
        setShowModal(false);
        setEditingId(null);
        toast.success(`Invoice ${result.invoiceNumber} updated`);
      } else {
        const result = await createInvoice({
          ...payload,
          status: "draft",
        } as any);
        dispatch({ type: "ADD_INVOICE", invoice: toInvoice(result) });
        setShowModal(false);
        toast.success(`Invoice ${result.invoiceNumber} created`);
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : editingId
            ? "Failed to update invoice"
            : "Failed to create invoice",
      );
    } finally {
      setSaving(false);
    }
  }

  async function markCredited(id: string) {
    const prev = invoices.find((i) => i.id === id);
    const ok = await confirm(
      "Mark this invoice as credited? You can then push a Credit Note (ACCRECCREDIT) to Xero from Settings.",
    );
    if (!ok) return;
    dispatch({
      type: "UPDATE_INVOICE",
      id,
      updates: { status: "credited" },
    });
    try {
      await updateInvoice(id, { status: "credited" });
      toast.success("Invoice marked as credited");
    } catch {
      if (prev)
        dispatch({
          type: "UPDATE_INVOICE",
          id,
          updates: { status: prev.status },
        });
      toast.error("Failed to mark invoice as credited");
    }
  }

  async function markPaid(id: string) {
    const prev = invoices.find((i) => i.id === id);
    const paidAt = new Date().toISOString();
    dispatch({
      type: "UPDATE_INVOICE",
      id,
      updates: { status: "paid", paid_at: paidAt },
    });
    try {
      await updateInvoice(id, { status: "paid", paidAt });
      toast.success("Invoice marked as paid");
    } catch {
      if (prev)
        dispatch({
          type: "UPDATE_INVOICE",
          id,
          updates: { status: prev.status, paid_at: prev.paid_at },
        });
      toast.error("Failed to update invoice");
    }
  }

  async function markSent(id: string) {
    const prev = invoices.find((i) => i.id === id);
    dispatch({ type: "UPDATE_INVOICE", id, updates: { status: "sent" } });
    try {
      await updateInvoice(id, { status: "sent" });
      toast.success("Invoice marked as sent");
    } catch {
      if (prev)
        dispatch({
          type: "UPDATE_INVOICE",
          id,
          updates: { status: prev.status },
        });
      toast.error("Failed to update invoice");
    }
  }

  const [pdfing, setPdfing] = useState(false);

  async function downloadInvoicePdf(inv: (typeof invoices)[0]) {
    setPdfing(true);
    try {
      const blob = await pdf(
        <InvoicePDF invoice={inv} company={settings as any} />,
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${inv.invoice_number}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      toast.error("Failed to generate PDF");
    } finally {
      setPdfing(false);
    }
  }

  async function handleDelete(id: string, invoiceNumber: string) {
    const ok = await confirm(
      `Delete invoice ${invoiceNumber}? This cannot be undone.`,
    );
    if (!ok) return;
    try {
      await deleteInvoice(id);
      dispatch({ type: "REMOVE_INVOICE", id });
      setSelected(null);
      toast.success(`Invoice ${invoiceNumber} deleted`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to delete invoice",
      );
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold" style={{ color: "var(--ink)" }}>
            Invoices
          </h1>
          <p className="text-sm mt-0.5" style={{ color: "var(--muted)" }}>
            Track payments and outstanding amounts
          </p>
        </div>
        <Btn onClick={openNew}>
          <Plus className="w-4 h-4" strokeWidth={1.5} /> New Invoice
        </Btn>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          accent
          label="Sales Outstanding"
          value={formatCurrency(totalOutstanding)}
          sub={`${salesInvoices.filter((i) => i.status === "sent" || i.status === "overdue").length} invoices`}
        />
        <div className="relative">
          <StatCard
            danger={overdueTotal > 0}
            label="Overdue"
            value={formatCurrency(overdueTotal)}
            sub={`${salesInvoices.filter((i) => i.status === "overdue").length} overdue`}
          />
          {overdueTotal > 0 && (
            <button
              onClick={() => setTab("overdue")}
              className="absolute bottom-4 right-4 text-xs font-semibold transition-colors hover:opacity-80"
              style={{
                color: "var(--danger)",
                fontFamily: "var(--font-heading)",
              }}
            >
              Filter overdue →
            </button>
          )}
        </div>
        <StatCard
          label="Collected"
          value={formatCurrency(totalPaid)}
          sub={`${salesInvoices.filter((i) => i.status === "paid").length} paid`}
        />
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          className="flex items-center gap-1 overflow-x-auto"
          style={{ borderBottom: "1px solid var(--border)" }}
        >
          {TABS.map((t) => {
            const count =
              t.id === "all"
                ? invoices.length
                : invoices.filter((i) => i.status === t.id).length;
            const isActive = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className="px-4 py-2.5 text-sm transition-colors flex items-center gap-1.5 whitespace-nowrap"
                style={
                  isActive
                    ? {
                        color: "var(--ink)",
                        fontWeight: 500,
                        borderBottom: "2px solid var(--accent)",
                        marginBottom: "-1px",
                      }
                    : { color: "var(--muted)" }
                }
              >
                {t.label}
                <span
                  className="inline-flex items-center justify-center px-1.5 py-0.5 text-[11px] font-bold tnum"
                  style={{
                    fontFamily: "var(--font-heading)",
                    backgroundColor: isActive
                      ? "var(--accent-bg)"
                      : "var(--surface-3)",
                    color: isActive ? "var(--accent)" : "var(--muted-2)",
                  }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <Select
            aria-label="Filter invoice type"
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as any)}
            className="w-40"
          >
            <option value="all">All Types</option>
            <option value="client">Client Sales</option>
            <option value="subcontractor">CIS Subcontractor</option>
          </Select>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search invoice, client, job..."
            className="h-9 text-sm w-56"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className={selectedInv ? "xl:col-span-2" : "xl:col-span-3"}>
          <Panel noPad>
            {filtered.length === 0 ? (
              invoices.length === 0 ? (
                <EmptyState
                  icon={Receipt}
                  title="No invoices yet"
                  description="Invoices bill clients for completed work and track what's outstanding, overdue, and paid."
                  primaryLabel="Create your first invoice"
                  onPrimary={openNew}
                  secondaryLabel="Open quotes"
                  onSecondary={() => navigate("/quotes")}
                  hint="You can also raise an invoice directly from any quote."
                />
              ) : (
                <EmptyState
                  icon={Search}
                  title="No invoices match this view"
                  description="Try a different tab, or check back once an invoice reaches this status."
                  primaryLabel="View all invoices"
                  onPrimary={() => setTab("all")}
                />
              )
            ) : (
              filtered.map((inv, i) => {
                const overdueDays =
                  inv.status === "overdue" ? daysOverdue(inv.due_date) : 0;
                const isOverdue = inv.status === "overdue";
                return (
                  <div
                    key={inv.id}
                    onClick={() =>
                      setSelected(selected === inv.id ? null : inv.id)
                    }
                    className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 px-5 py-4 cursor-pointer transition-colors hover:bg-[var(--surface-2)] group"
                    style={{
                      borderBottom:
                        i < filtered.length - 1
                          ? "1px solid var(--border)"
                          : "none",
                      backgroundColor: isOverdue
                        ? "var(--danger-bg)"
                        : selected === inv.id
                          ? "var(--surface-2)"
                          : undefined,
                      borderLeft: isOverdue
                        ? "3px solid var(--danger)"
                        : selected === inv.id
                          ? "3px solid var(--accent)"
                          : "3px solid transparent",
                    }}
                  >
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      <div
                        className="w-9 h-9 flex items-center justify-center flex-shrink-0"
                        style={{
                          backgroundColor: isOverdue
                            ? "rgba(178,58,38,0.12)"
                            : "var(--surface-3)",
                        }}
                      >
                        <Receipt
                          className="w-4 h-4"
                          style={{
                            color: isOverdue ? "var(--danger)" : "var(--muted)",
                          }}
                          strokeWidth={1.5}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2.5 mb-1 flex-wrap">
                          <span
                            className="text-sm font-semibold truncate"
                            style={{ color: "var(--ink)" }}
                          >
                            {inv.subcontractor_name ??
                              inv.client?.company_name ??
                              "—"}
                          </span>
                          {inv.subcontractor_id && (
                            <span
                              className="text-[10px] font-bold uppercase px-1.5 py-0.5"
                              style={{
                                backgroundColor: "var(--surface-3)",
                                color: "var(--ink-2)",
                              }}
                            >
                              CIS Bill
                            </span>
                          )}
                          {inv.reverse_charge && (
                            <span
                              className="text-[10px] font-bold uppercase px-1.5 py-0.5"
                              style={{
                                backgroundColor: "var(--accent-bg)",
                                color: "var(--accent)",
                              }}
                            >
                              DRC s.55A
                            </span>
                          )}
                          <span className="sm:hidden">
                            <Badge status={inv.status} />
                          </span>
                        </div>
                        <div
                          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
                          style={{ color: "var(--muted)" }}
                        >
                          <span className="font-mono font-medium">
                            {inv.invoice_number}
                          </span>
                          <span className="truncate">
                            {inv.job?.title ?? "—"}
                          </span>
                          {overdueDays > 0 && (
                            <span
                              className="font-bold flex-shrink-0"
                              style={{ color: "var(--danger)" }}
                            >
                              {overdueDays}d overdue
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-4 pl-12 sm:pl-0 flex-shrink-0">
                      <span className="hidden sm:block">
                        <Badge status={inv.status} />
                      </span>
                      <div className="text-right flex-shrink-0 w-28">
                        <div
                          className="text-sm font-bold tnum"
                          style={{ color: "var(--ink)" }}
                        >
                          {formatCurrency(inv.total_amount)}
                        </div>
                        <div
                          className="text-[11px] mt-0.5"
                          style={{
                            color: isOverdue
                              ? "var(--danger-ink)"
                              : "var(--muted)",
                          }}
                        >
                          Due {formatDate(inv.due_date)}
                        </div>
                      </div>
                      <ChevronRight
                        className={cn(
                          "w-4 h-4 flex-shrink-0 transition-opacity hidden sm:block",
                          selected === inv.id
                            ? "opacity-100"
                            : "opacity-0 group-hover:opacity-100",
                        )}
                        style={{ color: "var(--muted)" }}
                        strokeWidth={1.5}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </Panel>
        </div>

        {selectedInv && (
          <div>
            <Panel
              actions={
                <div className="flex items-center gap-1">
                  <button
                    onClick={() =>
                      handleDelete(selectedInv.id, selectedInv.invoice_number)
                    }
                    aria-label="Delete invoice"
                    className="p-1 transition-colors hover:bg-red-50"
                    style={{ color: "var(--danger)" }}
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                  <button
                    onClick={() => setSelected(null)}
                    aria-label="Close invoice details"
                    className="hover:text-[var(--ink)] transition-colors p-1"
                    style={{ color: "var(--muted)" }}
                  >
                    <X className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </div>
              }
            >
              <div className="space-y-5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span
                      className="text-xs font-mono font-medium"
                      style={{ color: "var(--muted)" }}
                    >
                      {selectedInv.invoice_number}
                    </span>
                    <Badge status={selectedInv.status} />
                  </div>
                  <p
                    className="text-base font-bold"
                    style={{ color: "var(--ink)" }}
                  >
                    {selectedInv.subcontractor_name ??
                      selectedInv.client?.company_name ??
                      "—"}
                  </p>
                  {selectedInv.reverse_charge && (
                    <span
                      className="inline-block mt-1 text-[10px] font-bold uppercase px-2 py-0.5"
                      style={{
                        backgroundColor: "var(--accent-bg)",
                        color: "var(--accent)",
                      }}
                    >
                      VAT Domestic Reverse Charge (s.55A)
                    </span>
                  )}
                </div>

                <div
                  className="space-y-3 pt-1"
                  style={{ borderTop: "1px solid var(--border)" }}
                >
                  {[
                    { label: "Job", value: selectedInv.job?.title ?? "—" },
                    {
                      label: "Issued",
                      value: formatDate(selectedInv.issued_date),
                      mono: true,
                    },
                    {
                      label: "Due",
                      value: formatDate(selectedInv.due_date),
                      mono: true,
                    },
                    {
                      label: "Paid",
                      value: selectedInv.paid_at
                        ? formatDate(selectedInv.paid_at)
                        : "—",
                      mono: true,
                    },
                  ].map(({ label, value, mono }) => (
                    <div
                      key={label}
                      className="flex justify-between items-baseline gap-3 pt-3"
                      style={{ borderTop: "1px solid var(--surface-3)" }}
                    >
                      <span
                        className="text-xs flex-shrink-0 font-medium uppercase tracking-wider"
                        style={{ color: "var(--muted)" }}
                      >
                        {label}
                      </span>
                      <span
                        className={cn(
                          "text-sm text-right truncate font-medium",
                          mono && "font-mono text-[13px]",
                        )}
                        style={{ color: "var(--ink)" }}
                      >
                        {value}
                      </span>
                    </div>
                  ))}
                </div>

                {(selectedInv.line_items?.length ?? 0) > 0 && (
                  <div
                    className="pt-3 space-y-1.5"
                    style={{ borderTop: "1px solid var(--border)" }}
                  >
                    <p
                      className="text-[10px] font-bold uppercase tracking-widest mb-1"
                      style={{ color: "var(--muted)" }}
                    >
                      Line Items
                    </p>
                    {selectedInv.line_items!.map((li) => (
                      <div
                        key={li.id}
                        className="flex justify-between gap-2 text-xs"
                      >
                        <span
                          className="truncate"
                          style={{ color: "var(--ink-2)" }}
                        >
                          {li.quantity} {li.unit} · {li.description}
                        </span>
                        <span
                          className="font-mono flex-shrink-0"
                          style={{ color: "var(--ink)" }}
                        >
                          {formatCurrency(li.total)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div
                  className="pt-3 space-y-2"
                  style={{ borderTop: "1px solid var(--border)" }}
                >
                  {[
                    {
                      label: "Subtotal",
                      value: formatCurrency(selectedInv.subtotal),
                    },
                    ...(selectedInv.subcontractor_id &&
                    (selectedInv.labour_amount != null ||
                      selectedInv.materials_amount != null)
                      ? [
                          {
                            label: "Labour / Materials",
                            value: `${formatCurrency(selectedInv.labour_amount ?? 0)} / ${formatCurrency(selectedInv.materials_amount ?? 0)}`,
                          },
                        ]
                      : []),
                    {
                      label: selectedInv.reverse_charge
                        ? "VAT (Reverse Charge 0%)"
                        : `VAT (${Math.round((selectedInv.vat_rate ?? (selectedInv.subtotal > 0 ? selectedInv.vat_amount / selectedInv.subtotal : 0.2)) * 100)}%)`,
                      value: formatCurrency(selectedInv.vat_amount),
                    },
                    ...(selectedInv.cis_deduction &&
                    selectedInv.cis_deduction > 0
                      ? [
                          {
                            label: "CIS Deduction",
                            value: `-${formatCurrency(selectedInv.cis_deduction)}`,
                          },
                        ]
                      : []),
                  ].map(({ label, value }) => (
                    <div key={label} className="flex justify-between text-sm">
                      <span
                        className="font-medium"
                        style={{ color: "var(--muted)" }}
                      >
                        {label}
                      </span>
                      <span
                        className="font-mono"
                        style={{ color: "var(--muted-2)" }}
                      >
                        {value}
                      </span>
                    </div>
                  ))}
                  <div
                    className="flex justify-between font-bold pt-2"
                    style={{ borderTop: "1px solid var(--border)" }}
                  >
                    <span
                      className="uppercase tracking-widest text-xs"
                      style={{ color: "var(--ink)" }}
                    >
                      Total
                    </span>
                    <span
                      className="font-mono tnum"
                      style={{ color: "var(--ink)", fontSize: "1.2rem" }}
                    >
                      {formatCurrency(selectedInv.total_amount)}
                    </span>
                  </div>
                </div>

                {selectedInv.notes && (
                  <div>
                    <p
                      className="text-[10px] font-bold uppercase tracking-widest mb-1.5"
                      style={{ color: "var(--muted)" }}
                    >
                      Notes
                    </p>
                    <p
                      className="text-sm leading-relaxed"
                      style={{ color: "var(--ink-2)" }}
                    >
                      {selectedInv.notes}
                    </p>
                  </div>
                )}

                <div
                  className="flex flex-col gap-2 pt-3"
                  style={{ borderTop: "1px solid var(--border)" }}
                >
                  {selectedInv.status === "draft" && (
                    <Btn
                      size="sm"
                      className="w-full justify-center"
                      onClick={() => markSent(selectedInv.id)}
                    >
                      Mark as Sent
                    </Btn>
                  )}
                  {(selectedInv.status === "sent" ||
                    selectedInv.status === "overdue") && (
                    <Btn
                      size="sm"
                      className="w-full justify-center"
                      onClick={() => markPaid(selectedInv.id)}
                    >
                      Mark as Paid
                    </Btn>
                  )}
                  <Btn
                    variant="outline"
                    size="sm"
                    className="w-full justify-center"
                    onClick={() => openEdit(selectedInv)}
                  >
                    <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} /> Edit
                    Invoice
                  </Btn>
                  {selectedInv.status !== "credited" &&
                    selectedInv.status !== "draft" && (
                      <Btn
                        variant="outline"
                        size="sm"
                        className="w-full justify-center"
                        onClick={() => markCredited(selectedInv.id)}
                      >
                        Mark as Credited
                      </Btn>
                    )}
                  <Btn
                    variant="outline"
                    size="sm"
                    className="w-full justify-center"
                    disabled={pdfing}
                    onClick={() => downloadInvoicePdf(selectedInv)}
                  >
                    <Download className="w-3.5 h-3.5" strokeWidth={1.5} />{" "}
                    {pdfing ? "Generating…" : "Download PDF"}
                  </Btn>
                </div>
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
        title={editingId ? "Edit Invoice" : "New Invoice"}
        wide
      >
        <div className="space-y-4">
          {!editingId && (
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: "client", label: "Client Sales Invoice" },
                  { id: "subcontractor", label: "Subcontractor CIS Bill" },
                ] as const
              ).map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      kind: k.id,
                      reverse_charge: false,
                    }))
                  }
                  className="px-3 py-2 text-xs font-medium text-center transition-colors"
                  style={{
                    border: `1px solid ${form.kind === k.id ? "var(--accent)" : "var(--border)"}`,
                    backgroundColor:
                      form.kind === k.id
                        ? "var(--accent-bg)"
                        : "var(--surface)",
                    color:
                      form.kind === k.id ? "var(--accent)" : "var(--ink-2)",
                  }}
                >
                  {k.label}
                </button>
              ))}
            </div>
          )}

          {form.kind === "client" ? (
            <Field label="Client" required error={errors.client_id}>
              <Select
                value={form.client_id}
                onChange={(e) => {
                  const cid = e.target.value;
                  const cl = clients.find((c) => c.id === cid);
                  setForm((f) => ({
                    ...f,
                    client_id: cid,
                    due_date: editingId
                      ? f.due_date
                      : computeDueDate(
                          f.issued_date,
                          cl?.payment_terms ?? settings.paymentTerms,
                        ),
                  }));
                }}
              >
                <option value="">Select client...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.company_name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field
              label="Subcontractor"
              required
              error={errors.subcontractor_id}
            >
              <Select
                value={form.subcontractor_id}
                onChange={(e) =>
                  setForm((f) => ({ ...f, subcontractor_id: e.target.value }))
                }
              >
                <option value="">Select subcontractor...</option>
                {subcontractors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.company_name} ({s.cis_status.toUpperCase()} ·{" "}
                    {s.cis_deduction_rate}% CIS)
                  </option>
                ))}
              </Select>
            </Field>
          )}

          <Field label="Related Job">
            <Select
              value={form.job_id}
              onChange={(e) =>
                setForm((f) => ({ ...f, job_id: e.target.value }))
              }
            >
              <option value="">None</option>
              {jobs
                .filter(
                  (j) =>
                    form.kind !== "client" ||
                    !form.client_id ||
                    j.client_id === form.client_id,
                )
                .map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.job_number} — {j.title}
                  </option>
                ))}
            </Select>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Issue Date">
              <Input
                type="date"
                value={form.issued_date}
                onChange={(e) => {
                  const nextIssued = e.target.value;
                  const cl = clients.find((c) => c.id === form.client_id);
                  setForm((f) => ({
                    ...f,
                    issued_date: nextIssued,
                    due_date: editingId
                      ? f.due_date
                      : computeDueDate(
                          nextIssued,
                          cl?.payment_terms ?? settings.paymentTerms,
                        ),
                  }));
                }}
              />
            </Field>
            <Field label="Due Date">
              <Input
                type="date"
                value={form.due_date}
                onChange={(e) =>
                  setForm((f) => ({ ...f, due_date: e.target.value }))
                }
              />
            </Field>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className="text-xs font-bold uppercase tracking-wider"
                style={{ color: "var(--muted)" }}
              >
                Itemized Line Items (optional)
              </span>
              <div className="flex items-center gap-2">
                {rateBook.length > 0 && (
                  <Select
                    aria-label="Add from Rate Book"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) addRateBookLine(e.target.value);
                    }}
                    className="h-8 text-xs w-44"
                  >
                    <option value="">+ Pick from Rate Book…</option>
                    {rateBook.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.description} (£{r.total_rate.toFixed(2)})
                      </option>
                    ))}
                  </Select>
                )}
                <Btn
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      line_items: [...f.line_items, makeEmptyLine()],
                    }))
                  }
                >
                  <Plus className="w-3 h-3" /> Add Line
                </Btn>
              </div>
            </div>
            {form.line_items.map((li) => (
              <div
                key={li.id}
                className="grid grid-cols-12 gap-2 items-center p-2"
                style={{
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--surface-2)",
                }}
              >
                <Input
                  className="col-span-5"
                  placeholder="Description"
                  value={li.description}
                  onChange={(e) =>
                    updateLineItem(li.id, "description", e.target.value)
                  }
                />
                <Input
                  className="col-span-2"
                  type="number"
                  min="0"
                  step="0.5"
                  value={li.quantity}
                  onChange={(e) =>
                    updateLineItem(li.id, "quantity", Number(e.target.value))
                  }
                />
                <Input
                  className="col-span-2"
                  placeholder="Unit"
                  value={li.unit}
                  onChange={(e) =>
                    updateLineItem(li.id, "unit", e.target.value)
                  }
                />
                <Input
                  className="col-span-2"
                  type="number"
                  min="0"
                  step="0.01"
                  value={li.unit_price}
                  onChange={(e) =>
                    updateLineItem(li.id, "unit_price", Number(e.target.value))
                  }
                />
                <button
                  type="button"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      line_items: f.line_items.filter((x) => x.id !== li.id),
                    }))
                  }
                  aria-label="Remove line"
                  className="col-span-1 flex justify-center"
                  style={{ color: "var(--danger)" }}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {!hasLineItems && (
            <Field
              label="Subtotal (£ excl. VAT)"
              required
              error={errors.subtotal}
            >
              <Input
                type="number"
                step="0.01"
                value={form.subtotal}
                onChange={(e) =>
                  setForm((f) => ({ ...f, subtotal: e.target.value }))
                }
                placeholder="0.00"
              />
            </Field>
          )}

          {form.kind === "subcontractor" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Labour Element (£ CIS Deductible)">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.labour_amount}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, labour_amount: e.target.value }))
                  }
                  placeholder="Auto (= subtotal - materials)"
                />
              </Field>
              <Field label="Materials Element (£ Zero CIS)">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.materials_amount}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, materials_amount: e.target.value }))
                  }
                  placeholder="0.00"
                />
              </Field>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <Field label="VAT Rate">
              <Select
                disabled={form.reverse_charge}
                value={String(effectiveVatRate)}
                onChange={(e) =>
                  setForm((f) => ({ ...f, vat_rate: Number(e.target.value) }))
                }
              >
                <option value="0.2">20% — Standard UK VAT</option>
                <option value="0.05">5% — Reduced UK VAT</option>
                <option value="0">0% — Zero-Rated / Exempt</option>
              </Select>
            </Field>
            <label className="flex items-center gap-2 text-xs pt-5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.reverse_charge}
                onChange={(e) =>
                  setForm((f) => ({ ...f, reverse_charge: e.target.checked }))
                }
              />
              <span style={{ color: "var(--ink-2)" }}>
                VAT Domestic Reverse Charge (s.55A)
              </span>
            </label>
          </div>

          {subtotal > 0 && (
            <div
              className="p-4 space-y-2"
              style={{
                backgroundColor: "var(--surface-2)",
                border: "1px solid var(--border)",
              }}
            >
              {[
                { label: "Subtotal", value: formatCurrency(subtotal) },
                {
                  label: form.reverse_charge
                    ? "VAT (Reverse Charge 0%)"
                    : `VAT (${Math.round(effectiveVatRate * 100)}%)`,
                  value: formatCurrency(vatAmount),
                },
                ...(form.kind === "subcontractor" && cisPreview > 0
                  ? [
                      {
                        label: `Estimated CIS (${selectedSub?.cis_deduction_rate ?? 0}%)`,
                        value: `-${formatCurrency(cisPreview)}`,
                      },
                    ]
                  : []),
                {
                  label:
                    form.kind === "subcontractor" && cisPreview > 0
                      ? "Net Payable"
                      : "Total",
                  value: formatCurrency(total - cisPreview),
                },
              ].map(({ label, value }) => (
                <div key={label} className="flex justify-between text-sm">
                  <span style={{ color: "var(--muted)" }}>{label}</span>
                  <span
                    style={{
                      color:
                        label === "Total" || label === "Net Payable"
                          ? "var(--ink)"
                          : "var(--muted-2)",
                      fontFamily: "var(--font-heading)",
                      fontWeight:
                        label === "Total" || label === "Net Payable"
                          ? 600
                          : 400,
                    }}
                  >
                    {value}
                  </span>
                </div>
              ))}
            </div>
          )}
          <Field label="Notes">
            <Textarea
              value={form.notes}
              onChange={(e) =>
                setForm((f) => ({ ...f, notes: e.target.value }))
              }
              placeholder="e.g. Stage 1 — first fix containment & cabling complete"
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
                  : "Create Invoice"}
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
