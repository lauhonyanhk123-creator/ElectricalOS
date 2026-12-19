import { useState, useRef } from "react";
import {
  Upload,
  Download,
  CheckCircle,
  AlertCircle,
  AlertTriangle,
  Check,
  ArrowRight,
  X,
  FileText,
  Users,
  Briefcase,
  HardHat,
  BookOpen,
} from "lucide-react";
import { useApp } from "../store/AppContext";
import { useRole } from "../hooks/useRole";
import { Btn } from "../components/ui/Btn";
import { Panel } from "../components/ui/Panel";
import { Badge } from "../components/ui/Badge";
import { toast } from "sonner";
import {
  toClient,
  toJob,
  toRateBookEntry,
  toSubcontractor,
} from "../lib/apiTransforms";

const BASE = (import.meta as any).env?.BASE_URL?.replace(/\/$/, "") ?? "";

type ImportTab = "clients" | "jobs" | "subcontractors" | "ratebook";

const TAB_CONFIG: Record<
  ImportTab,
  {
    fields: string[];
    aliases: Record<string, string[]>;
    required: string;
    sampleCSV: string;
    sampleFile: string;
    endpoint: string;
  }
> = {
  clients: {
    fields: [
      "company_name",
      "client_type",
      "contact_name",
      "email",
      "phone",
      "address",
      "payment_terms",
      "vat_number",
      "notes",
    ],
    aliases: {
      company_name: ["company_name", "company", "name"],
      client_type: ["client_type", "type"],
      contact_name: ["contact_name", "contact"],
      email: ["email"],
      phone: ["phone", "telephone"],
      address: ["address", "site_address"],
      payment_terms: ["payment_terms", "terms"],
      vat_number: ["vat_number", "vat"],
      notes: ["notes"],
    },
    required: "company_name",
    sampleCSV: `company_name,client_type,contact_name,email,phone,address,payment_terms,vat_number,notes
Voltcraft Industrial Ltd,commercial,John Smith,john@voltcraft-ind.co.uk,0121 000 0001,"Unit 1 Business Park, Birmingham, B1 1AA",30 days,GB123456789,Key account
Midlands Retail Group,commercial,Sarah Jones,sarah@midlandsretail.co.uk,0121 000 0002,"12 Trade Street, Coventry, CV1 2BB",14 days,,`,
    sampleFile: "electricalos-clients-template.csv",
    endpoint: "/api/clients",
  },
  jobs: {
    fields: [
      "title",
      "type",
      "status",
      "value",
      "start_date",
      "end_date",
      "site_address",
      "description",
    ],
    aliases: {
      title: ["title", "job_title"],
      type: ["type", "job_type"],
      status: ["status"],
      value: ["value", "contract_value"],
      start_date: ["start_date"],
      end_date: ["end_date"],
      site_address: ["site_address", "address"],
      description: ["description", "notes"],
    },
    required: "title",
    sampleCSV: `title,type,status,value,start_date,end_date,site_address,description
Unit 4 3-Phase Distribution Upgrade,commercial_fitout,active,45000,2026-02-01,2026-04-30,"Aston Cross Business Park, Birmingham",Main LV switchgear and sub-main distribution installation
Retail Park Periodic EICR & Remedials,eicr,quoted,28000,2026-03-15,,"Business Park, Solihull","Full 5-year EICR inspection, thermal imaging and C2 remedials"`,
    sampleFile: "electricalos-jobs-template.csv",
    endpoint: "/api/jobs",
  },
  subcontractors: {
    fields: [
      "company_name",
      "contact_name",
      "trade",
      "email",
      "phone",
      "utr_number",
      "cis_status",
      "scheme_membership",
      "scheme_number",
    ],
    aliases: {
      company_name: ["company_name", "company"],
      contact_name: ["contact_name", "contact"],
      trade: ["trade", "discipline"],
      email: ["email"],
      phone: ["phone"],
      utr_number: ["utr_number", "utr"],
      cis_status: ["cis_status"],
      scheme_membership: ["scheme_membership", "scheme"],
      scheme_number: ["scheme_number"],
    },
    required: "company_name",
    sampleCSV: `company_name,contact_name,trade,email,phone,utr_number,cis_status,scheme_membership,scheme_number
Midlands Testing & Compliance Ltd,Pat Sparks,EICR & Testing,pat@midlandstesting.co.uk,07700 900111,1234567890,verified_net,NICEIC,NIC-049281`,
    sampleFile: "electricalos-subcontractors-template.csv",
    endpoint: "/api/subcontractors",
  },
  ratebook: {
    fields: [
      "category",
      "description",
      "unit",
      "labour_rate",
      "material_rate",
      "equipment_rate",
      "notes",
    ],
    aliases: {
      category: ["category"],
      description: ["description", "item"],
      unit: ["unit"],
      labour_rate: ["labour_rate", "labour"],
      material_rate: ["material_rate", "material"],
      equipment_rate: ["equipment_rate", "equipment"],
      notes: ["notes"],
    },
    required: "description",
    sampleCSV: `category,description,unit,labour_rate,material_rate,equipment_rate,notes
Power & Circuits,Supply & fit double 13A socket outlet (first & second fix),Pt,65.00,18.50,0,Amendment 2 RCD protected
Distribution Boards,Supply & fit 12-way metal RCBO consumer unit inc. SPD & EIC,No,420.00,285.00,0,Includes Part P notification`,
    sampleFile: "electricalos-ratebook-template.csv",
    endpoint: "/api/rate-book",
  },
};

const STEPS = ["Upload", "Map columns", "Review", "Import"];

function StepStrip({ current }: { current: number }) {
  return (
    <div className="flex items-center flex-wrap gap-y-2">
      {STEPS.map((label, i) => {
        const state = i < current ? "done" : i === current ? "current" : "todo";
        return (
          <div key={label} className="flex items-center">
            <div className="flex items-center gap-1.5">
              <span
                className="flex items-center justify-center flex-shrink-0"
                style={{
                  width: 20,
                  height: 20,
                  fontFamily: "var(--font-heading)",
                  fontSize: 11,
                  fontWeight: 700,
                  color: state === "todo" ? "var(--muted-2)" : "#ffffff",
                  backgroundColor:
                    state === "done"
                      ? "var(--ink-navy)"
                      : state === "current"
                        ? "var(--accent)"
                        : "var(--surface-2)",
                  border:
                    state === "todo" ? "1px solid var(--border-2)" : "none",
                }}
              >
                {state === "done" ? (
                  <Check className="w-3 h-3" strokeWidth={2} />
                ) : (
                  i + 1
                )}
              </span>
              <span
                style={{
                  fontFamily: "var(--font-heading)",
                  fontSize: 12,
                  fontWeight: state === "current" ? 600 : 500,
                  color:
                    state === "current"
                      ? "var(--ink)"
                      : state === "done"
                        ? "var(--ink-navy)"
                        : "var(--muted-2)",
                }}
              >
                {label}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <div
                className="flex-shrink-0"
                style={{
                  width: 28,
                  height: 1,
                  margin: "0 10px",
                  backgroundColor:
                    i < current ? "var(--ink-navy)" : "var(--border)",
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * RFC 4180 multi-line CSV parser supporting UTF-8 BOM, CRLF/LF, and embedded
 * newlines inside quoted values.
 */
function parseCSVRecords(rawText: string): string[][] {
  const text = rawText.replace(/^\ufeff/, "");
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" && text[i + 1] === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) records.push(row);
      row = [];
      field = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) records.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== "")) records.push(row);
  return records;
}

function parseCSV(text: string): {
  headers: string[];
  rows: Record<string, string>[];
} {
  const records = parseCSVRecords(text);
  if (records.length < 2) return { headers: [], rows: [] };
  const headers = records[0].map((h) => h.trim());
  const rows = records.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = (vals[i] ?? "").trim();
    });
    return obj;
  });
  return { headers, rows };
}

function downloadCSV(content: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface PreviewRow {
  data: Record<string, string>;
  status: "pending" | "success" | "error";
  error?: string;
}

export function ImportPage() {
  const { dispatch } = useApp();
  const isAdmin = useRole() === "admin";
  const [tab, setTab] = useState<ImportTab>("clients");
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [done, setDone] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const cfg = TAB_CONFIG[tab];
  const expectedFields = cfg.fields;
  const aliases = cfg.aliases;
  const requiredField = cfg.required;
  const sampleCSV = cfg.sampleCSV;
  const sampleFile = cfg.sampleFile;

  function matchField(header: string): string | null {
    const h = header.trim().toLowerCase();
    for (const field of expectedFields) {
      if ((aliases[field] ?? [field]).includes(h)) return field;
    }
    return null;
  }

  function reset() {
    setRows([]);
    setHeaders([]);
    setColumnMap({});
    setDone(false);
    setReviewed(false);
  }

  function loadText(text: string) {
    const parsed = parseCSV(text);
    if (!parsed.rows.length) {
      toast.error("No data rows found in the CSV");
      return;
    }
    const autoMap: Record<string, string> = {};
    for (const h of parsed.headers) {
      autoMap[h] = matchField(h) ?? "";
    }
    setHeaders(parsed.headers);
    setColumnMap(autoMap);
    setRows(parsed.rows.map((r) => ({ data: r, status: "pending" })));
    setDone(false);
    setReviewed(false);
  }

  function handleFile(file: File) {
    if (!file.name.toLowerCase().endsWith(".csv") && file.type !== "text/csv") {
      toast.error("Please upload a CSV file");
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => loadText(e.target?.result as string);
    reader.readAsText(file);
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  async function runImport() {
    if (!rows.length) return;
    setImporting(true);
    let successCount = 0;

    const updated = [...rows];
    for (let i = 0; i < updated.length; i++) {
      if (updated[i].status === "success") continue;
      try {
        const raw = updated[i].data;
        const d: Record<string, string> = {};
        for (const h of headers) {
          const dest = columnMap[h];
          if (dest) d[dest] = raw[h] ?? "";
        }

        let payload: Record<string, any> = {};
        if (tab === "clients") {
          payload = {
            companyName: d.company_name || "",
            clientType: d.client_type || undefined,
            contactName: d.contact_name || undefined,
            email: d.email || undefined,
            phone: d.phone || undefined,
            address: d.address || undefined,
            paymentTerms: d.payment_terms || undefined,
            vatNumber: d.vat_number || undefined,
            notes: d.notes || undefined,
          };
          if (!payload.companyName) throw new Error("company_name required");
        } else if (tab === "jobs") {
          const parsedVal = d.value
            ? Number(d.value.replace(/[£,\s]/g, ""))
            : undefined;
          if (parsedVal !== undefined && !Number.isFinite(parsedVal)) {
            throw new Error(`Invalid job value "${d.value}"`);
          }
          payload = {
            title: d.title || "",
            type: d.type || "commercial_fitout",
            status: d.status || "quoted",
            value: parsedVal,
            startDate: d.start_date || undefined,
            endDate: d.end_date || undefined,
            siteAddress: d.site_address || undefined,
            description: d.description || undefined,
          };
          if (!payload.title) throw new Error("title required");
        } else if (tab === "subcontractors") {
          const cisStatus = d.cis_status || "unverified";
          payload = {
            companyName: d.company_name || "",
            contactName: d.contact_name || undefined,
            trade: d.trade || undefined,
            email: d.email || undefined,
            phone: d.phone || undefined,
            ...(isAdmin
              ? {
                  utrNumber: d.utr_number
                    ? d.utr_number.replace(/\s+/g, "")
                    : undefined,
                  cisStatus,
                  cisDeductionRate:
                    cisStatus === "gross"
                      ? 0
                      : cisStatus === "net" || cisStatus === "verified_net"
                        ? 20
                        : 30,
                }
              : {}),
            schemeMembership: d.scheme_membership || undefined,
            schemeNumber: d.scheme_number || undefined,
          };
          if (!payload.companyName) throw new Error("company_name required");
        } else {
          const parseMoney = (rawVal: string | undefined) => {
            if (!rawVal) return 0;
            const n = Number(rawVal.replace(/[£,\s]/g, ""));
            if (!Number.isFinite(n))
              throw new Error(`Invalid rate "${rawVal}"`);
            return n;
          };
          payload = {
            category: d.category || "General",
            description: d.description || "",
            unit: d.unit || "No",
            labourRate: parseMoney(d.labour_rate),
            materialRate: parseMoney(d.material_rate),
            equipmentRate: parseMoney(d.equipment_rate),
            notes: d.notes || undefined,
          };
          if (!payload.description) throw new Error("description required");
        }

        const res = await fetch(`${BASE}${cfg.endpoint}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `HTTP ${res.status}`);
        }
        const created = await res.json();
        if (tab === "clients") {
          dispatch({ type: "ADD_CLIENT", client: toClient(created) });
        } else if (tab === "jobs") {
          dispatch({ type: "ADD_JOB", job: toJob(created) });
        } else if (tab === "subcontractors") {
          dispatch({
            type: "ADD_SUBCONTRACTOR",
            sub: toSubcontractor(created),
          });
        } else {
          dispatch({
            type: "ADD_RATE_BOOK",
            entry: toRateBookEntry(created),
          });
        }
        updated[i] = { ...updated[i], status: "success" };
        successCount++;
      } catch (err: any) {
        updated[i] = { ...updated[i], status: "error", error: err.message };
      }
      setRows([...updated]);
    }

    setImporting(false);
    setDone(true);
    toast.success(`${successCount} of ${updated.length} records imported`);
  }

  const pending = rows.filter((r) => r.status === "pending").length;
  const success = rows.filter((r) => r.status === "success").length;
  const errors = rows.filter((r) => r.status === "error").length;

  const mappedHeaders = headers.map((h) => ({
    header: h,
    dest: columnMap[h] || null,
  }));
  const requiredMapped = mappedHeaders.some((m) => m.dest === requiredField);

  const currentStep = !rows.length
    ? 0
    : !reviewed
      ? 1
      : importing || done
        ? 3
        : 2;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col gap-4">
        <div>
          <h1
            className="text-xl font-semibold"
            style={{
              color: "var(--ink)",
              fontFamily: "var(--font-heading)",
            }}
          >
            Bulk Import
          </h1>
          <p className="text-sm mt-0.5" style={{ color: "var(--muted)" }}>
            Import clients, jobs, subcontractors, and Rate Book items from CSV
          </p>
        </div>
        <StepStrip current={currentStep} />
      </div>

      <div
        className="flex items-center gap-1 overflow-x-auto"
        style={{ borderBottom: "1px solid var(--border)" }}
      >
        {[
          { id: "clients" as const, label: "Clients", icon: Users },
          { id: "jobs" as const, label: "Jobs", icon: Briefcase },
          {
            id: "subcontractors" as const,
            label: "Subcontractors",
            icon: HardHat,
          },
          { id: "ratebook" as const, label: "Rate Book", icon: BookOpen },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setTab(t.id);
              reset();
            }}
            className="flex items-center gap-2 px-4 py-2.5 text-sm transition-colors"
            style={
              tab === t.id
                ? {
                    color: "var(--ink)",
                    fontWeight: 500,
                    borderBottom: "2px solid var(--accent)",
                    marginBottom: "-1px",
                  }
                : { color: "var(--muted)" }
            }
          >
            <t.icon className="w-3.5 h-3.5" strokeWidth={1.5} />
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          {!rows.length ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              onClick={() => fileRef.current?.click()}
              className="cursor-pointer flex flex-col items-center justify-center gap-4 py-16 transition-all"
              style={{
                border: `2px dashed ${dragging ? "var(--accent)" : "var(--border)"}`,
                backgroundColor: dragging
                  ? "var(--accent-bg)"
                  : "var(--surface)",
              }}
            >
              <input
                ref={fileRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.[0]) handleFile(e.target.files[0]);
                }}
              />
              <div
                className="w-12 h-12 flex items-center justify-center"
                style={{ backgroundColor: "var(--surface-2)" }}
              >
                <Upload
                  className="w-6 h-6"
                  style={{ color: "var(--muted)" }}
                  strokeWidth={1.5}
                />
              </div>
              <div className="text-center">
                <p
                  className="text-sm font-medium"
                  style={{ color: "var(--ink)" }}
                >
                  Drop your CSV here or click to browse
                </p>
                <p className="text-xs mt-1" style={{ color: "var(--muted)" }}>
                  Must match the expected column format below
                </p>
              </div>
            </div>
          ) : !reviewed ? (
            <Panel
              noPad
              title="Map columns"
              actions={
                <span className="text-xs" style={{ color: "var(--muted)" }}>
                  {headers.length} column{headers.length !== 1 ? "s" : ""}{" "}
                  detected
                </span>
              }
            >
              {!requiredMapped && (
                <div
                  className="flex items-start gap-2.5 px-4 py-3"
                  style={{
                    backgroundColor: "var(--warning-bg)",
                    color: "var(--warning-ink)",
                    borderBottom: "1px solid var(--border)",
                  }}
                >
                  <AlertTriangle
                    className="w-4 h-4 flex-shrink-0 mt-0.5"
                    strokeWidth={1.5}
                  />
                  <span className="text-xs leading-relaxed">
                    No column matches the required field{" "}
                    <code className="font-mono">{requiredField}</code> — rows
                    will fail to import without it.
                  </span>
                </div>
              )}
              <div>
                {mappedHeaders.map(({ header, dest }, i) => (
                  <div
                    key={header + i}
                    className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 px-4 py-2.5"
                    style={{
                      borderBottom:
                        i < mappedHeaders.length - 1
                          ? "1px solid var(--surface-3)"
                          : "none",
                    }}
                  >
                    <span
                      className="text-sm font-mono truncate sm:w-1/3"
                      style={{ color: "var(--ink)" }}
                    >
                      {header}
                    </span>
                    <ArrowRight
                      className="w-3.5 h-3.5 flex-shrink-0 hidden sm:block"
                      style={{ color: "var(--muted-2)" }}
                      strokeWidth={1.5}
                    />
                    <select
                      aria-label={`Map ${header}`}
                      value={dest ?? ""}
                      onChange={(e) =>
                        setColumnMap((prev) => ({
                          ...prev,
                          [header]: e.target.value,
                        }))
                      }
                      className="el-input text-xs font-mono sm:max-w-[220px]"
                    >
                      <option value="">(skip column)</option>
                      {expectedFields.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                    {!dest && <Badge status="skipped" />}
                  </div>
                ))}
              </div>
              <div
                className="flex items-center justify-between gap-3 p-4"
                style={{ borderTop: "1px solid var(--surface-3)" }}
              >
                <Btn variant="outline" onClick={reset}>
                  Back
                </Btn>
                <Btn onClick={() => setReviewed(true)}>
                  Preview {rows.length} row{rows.length !== 1 ? "s" : ""}
                </Btn>
              </div>
            </Panel>
          ) : (
            <Panel
              noPad
              title={`Preview — ${rows.length} row${rows.length !== 1 ? "s" : ""}`}
              actions={
                <div className="flex items-center gap-2.5">
                  {done && (
                    <div className="flex items-center gap-3 text-xs font-mono tnum">
                      <span style={{ color: "var(--success)" }}>
                        ✓ {success}
                      </span>
                      {errors > 0 && (
                        <span style={{ color: "var(--danger)" }}>
                          ✗ {errors}
                        </span>
                      )}
                    </div>
                  )}
                  {!done && !importing && (
                    <Btn
                      size="sm"
                      variant="outline"
                      onClick={() => setReviewed(false)}
                    >
                      Back
                    </Btn>
                  )}
                  <button
                    onClick={reset}
                    className="el-icon-btn hover:bg-[var(--surface-2)]"
                  >
                    <X
                      className="w-4 h-4"
                      style={{ color: "var(--muted)" }}
                      strokeWidth={1.5}
                    />
                  </button>
                </div>
              }
            >
              <div className="overflow-x-auto max-h-96">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr
                      style={{
                        borderBottom: "1px solid var(--border)",
                        backgroundColor: "var(--surface)",
                        position: "sticky",
                        top: 0,
                      }}
                    >
                      <th
                        className="py-2 px-3 font-bold uppercase tracking-widest"
                        style={{ color: "var(--muted)", width: 32 }}
                      >
                        #
                      </th>
                      {headers.map((h) => (
                        <th
                          key={h}
                          className="py-2 px-3 font-bold uppercase tracking-widest"
                          style={{ color: "var(--muted)" }}
                        >
                          {h}
                        </th>
                      ))}
                      <th
                        className="py-2 px-3 font-bold uppercase tracking-widest"
                        style={{ color: "var(--muted)" }}
                      >
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, i) => (
                      <tr
                        key={i}
                        className="transition-colors"
                        style={{
                          borderBottom: "1px solid var(--surface-3)",
                          backgroundColor:
                            row.status === "success"
                              ? "var(--success-bg)"
                              : row.status === "error"
                                ? "var(--danger-bg)"
                                : undefined,
                        }}
                      >
                        <td
                          className="py-2 px-3 font-mono tnum"
                          style={{ color: "var(--muted-2)" }}
                        >
                          {i + 1}
                        </td>
                        {headers.map((h) => (
                          <td
                            key={h}
                            className="py-2 px-3 max-w-[160px] truncate"
                            style={{ color: "var(--ink-2)" }}
                            title={row.data[h]}
                          >
                            {row.data[h] || (
                              <span style={{ color: "var(--border)" }}>—</span>
                            )}
                          </td>
                        ))}
                        <td className="py-2 px-3">
                          {row.status === "pending" && (
                            <span style={{ color: "var(--muted-2)" }}>
                              Pending
                            </span>
                          )}
                          {row.status === "success" && (
                            <span
                              className="flex items-center gap-1"
                              style={{ color: "var(--success)" }}
                            >
                              <CheckCircle
                                className="w-3 h-3"
                                strokeWidth={1.5}
                              />{" "}
                              Imported
                            </span>
                          )}
                          {row.status === "error" && (
                            <span
                              className="flex items-center gap-1"
                              style={{ color: "var(--danger)" }}
                              title={row.error}
                            >
                              <AlertCircle
                                className="w-3 h-3"
                                strokeWidth={1.5}
                              />{" "}
                              {row.error?.slice(0, 24)}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!done && pending > 0 && (
                <div
                  className="p-4"
                  style={{ borderTop: "1px solid var(--surface-3)" }}
                >
                  <Btn
                    className="w-full justify-center"
                    onClick={runImport}
                    disabled={importing}
                  >
                    {importing
                      ? `Importing… (${success}/${rows.length})`
                      : `Import ${pending} record${pending !== 1 ? "s" : ""}`}
                  </Btn>
                </div>
              )}
              {done && errors > 0 && (
                <div
                  className="p-4"
                  style={{ borderTop: "1px solid var(--surface-3)" }}
                >
                  <Btn
                    className="w-full justify-center"
                    onClick={runImport}
                    disabled={importing}
                  >
                    Retry {errors} failed record{errors !== 1 ? "s" : ""}
                  </Btn>
                </div>
              )}
            </Panel>
          )}
        </div>

        <div className="space-y-4">
          <Panel title="Download template">
            <p className="text-sm mb-3" style={{ color: "var(--muted)" }}>
              Start from our sample CSV to make sure your columns match the
              expected format.
            </p>
            <Btn
              variant="outline"
              size="sm"
              className="w-full justify-center"
              onClick={() => downloadCSV(sampleCSV, sampleFile)}
            >
              <Download className="w-3.5 h-3.5" strokeWidth={1.5} /> Download
              sample CSV
            </Btn>
          </Panel>

          <Panel title="Expected columns">
            <div className="space-y-1.5">
              {expectedFields.map((f) => (
                <div key={f} className="flex items-center gap-2">
                  <FileText
                    className="w-3 h-3 flex-shrink-0"
                    style={{ color: "var(--muted-2)" }}
                    strokeWidth={1.5}
                  />
                  <code
                    className="text-xs font-mono"
                    style={{ color: "var(--ink-2)" }}
                  >
                    {f}
                  </code>
                </div>
              ))}
            </div>
            <p className="text-[11px] mt-3" style={{ color: "var(--muted-2)" }}>
              Column order doesn't matter — headers are matched by name.
            </p>
          </Panel>

          <Panel title="Tips">
            <ul className="space-y-2 text-sm" style={{ color: "var(--muted)" }}>
              <li>• First row must be column headers</li>
              <li>• Wrap values containing commas in double quotes</li>
              <li>• Dates must be in YYYY-MM-DD format</li>
              <li>
                • <code className="font-mono text-xs">value</code> must be a
                number (no £ sign)
              </li>
              <li>
                • Blank fields are left empty — safe to import partial data
              </li>
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
