import { useState, useEffect, useRef } from "react";
import {
  Search,
  Briefcase,
  Receipt,
  FileText,
  Users,
  HardHat,
  ShieldCheck,
  Wrench,
  X,
} from "lucide-react";
import { useLocation } from "wouter";
import { useApp } from "../../store/AppContext";
import { useRole } from "../../hooks/useRole";
import { formatCurrency } from "../../lib/utils";

interface SearchResult {
  id: string;
  type:
    | "job"
    | "certificate"
    | "invoice"
    | "quote"
    | "client"
    | "subcontractor"
    | "equipment";
  title: string;
  subtitle: string;
  href: string;
  badge?: string;
  badgeColor?: string;
}

const TYPE_ICON = {
  job: Briefcase,
  certificate: ShieldCheck,
  invoice: Receipt,
  quote: FileText,
  client: Users,
  subcontractor: HardHat,
  equipment: Wrench,
};

const TYPE_LABEL = {
  job: "Job",
  certificate: "Certificate",
  invoice: "Invoice",
  quote: "Quote",
  client: "Client",
  subcontractor: "Subcontractor",
  equipment: "Equipment",
};

interface GlobalSearchProps {
  open: boolean;
  onClose: () => void;
}

export function GlobalSearch({ open, onClose }: GlobalSearchProps) {
  const { state } = useApp();
  const role = useRole();
  const canManage = role === "admin" || role === "manager";
  const [, navigate] = useLocation();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelected(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  const q = query.toLowerCase().trim();

  const results: SearchResult[] =
    q.length < 1
      ? []
      : [
          ...state.jobs
            .filter(
              (j) =>
                j.title.toLowerCase().includes(q) ||
                j.job_number.toLowerCase().includes(q) ||
                j.site_address?.toLowerCase().includes(q) ||
                j.client?.company_name.toLowerCase().includes(q),
            )
            .slice(0, 4)
            .map((j) => ({
              id: j.id,
              type: "job" as const,
              title: j.title,
              subtitle: `${j.job_number} · ${j.client?.company_name ?? "—"}`,
              href: `/jobs/${j.id}`,
              badge: j.status.toUpperCase(),
              badgeColor:
                j.status === "active"
                  ? "#15803d"
                  : j.status === "complete"
                    ? "var(--accent)"
                    : "var(--muted-2)",
            })),
          ...state.certificates
            .filter(
              (c) =>
                c.cert_number.toLowerCase().includes(q) ||
                c.site_address?.toLowerCase().includes(q) ||
                c.client_name?.toLowerCase().includes(q) ||
                c.inspector_name?.toLowerCase().includes(q) ||
                c.job_number?.toLowerCase().includes(q),
            )
            .slice(0, 4)
            .map((c) => ({
              id: c.id,
              type: "certificate" as const,
              title: `${c.cert_number} (${c.type.toUpperCase()})`,
              subtitle: `${c.site_address ?? c.client_name ?? "—"} · ${c.inspector_name ?? "—"}`,
              href: "/certificates",
              badge: c.outcome.toUpperCase(),
              badgeColor:
                c.outcome === "unsatisfactory"
                  ? "var(--danger)"
                  : c.outcome === "satisfactory"
                    ? "#15803d"
                    : "var(--muted-2)",
            })),
          ...(canManage
            ? state.invoices
                .filter(
                  (i) =>
                    i.invoice_number.toLowerCase().includes(q) ||
                    i.client?.company_name.toLowerCase().includes(q) ||
                    i.subcontractor_name?.toLowerCase().includes(q) ||
                    i.job?.title.toLowerCase().includes(q),
                )
                .slice(0, 3)
                .map((i) => ({
                  id: i.id,
                  type: "invoice" as const,
                  title: `${i.invoice_number} — ${i.client?.company_name ?? i.subcontractor_name ?? "—"}`,
                  subtitle: `${formatCurrency(i.total_amount)} · ${i.status.toUpperCase()}`,
                  href: "/invoices",
                  badge: i.status.toUpperCase(),
                  badgeColor:
                    i.status === "paid"
                      ? "#15803d"
                      : i.status === "overdue"
                        ? "var(--danger)"
                        : "var(--muted-2)",
                }))
            : []),
          ...(canManage
            ? state.quotes
                .filter(
                  (q2) =>
                    q2.quote_number.toLowerCase().includes(q) ||
                    q2.title?.toLowerCase().includes(q) ||
                    q2.client?.company_name.toLowerCase().includes(q),
                )
                .slice(0, 3)
                .map((q2) => ({
                  id: q2.id,
                  type: "quote" as const,
                  title: `${q2.quote_number} — ${q2.title ?? "—"}`,
                  subtitle: `${q2.client?.company_name ?? "—"} · ${formatCurrency(q2.total_amount)}`,
                  href: "/quotes",
                  badge: q2.status.toUpperCase(),
                  badgeColor:
                    q2.status === "accepted"
                      ? "#15803d"
                      : q2.status === "declined"
                        ? "var(--danger)"
                        : "var(--muted-2)",
                }))
            : []),
          ...(canManage
            ? state.clients
                .filter(
                  (c) =>
                    c.company_name.toLowerCase().includes(q) ||
                    c.contact_name?.toLowerCase().includes(q) ||
                    c.email?.toLowerCase().includes(q),
                )
                .slice(0, 3)
                .map((c) => ({
                  id: c.id,
                  type: "client" as const,
                  title: c.company_name,
                  subtitle: `${c.contact_name ?? "—"} · ${c.email ?? "—"}`,
                  href: "/clients",
                }))
            : []),
          ...(canManage
            ? state.subcontractors
                .filter(
                  (s) =>
                    s.company_name.toLowerCase().includes(q) ||
                    s.trade?.toLowerCase().includes(q) ||
                    s.contact_name?.toLowerCase().includes(q),
                )
                .slice(0, 3)
                .map((s) => ({
                  id: s.id,
                  type: "subcontractor" as const,
                  title: s.company_name,
                  subtitle: `${s.trade ?? "—"} · ${s.contact_name ?? "—"}`,
                  href: "/subcontractors",
                  badge: s.cis_status.toUpperCase(),
                  badgeColor:
                    s.cis_status === "gross"
                      ? "#15803d"
                      : s.cis_status === "unverified"
                        ? "var(--danger)"
                        : "var(--muted-2)",
                }))
            : []),
          ...state.equipment
            .filter(
              (e) =>
                e.name.toLowerCase().includes(q) ||
                e.serial_number?.toLowerCase().includes(q) ||
                e.registration?.toLowerCase().includes(q) ||
                e.assigned_to?.toLowerCase().includes(q),
            )
            .slice(0, 3)
            .map((e) => ({
              id: e.id,
              type: "equipment" as const,
              title: e.name,
              subtitle: `${e.serial_number ?? e.registration ?? "—"} · ${e.assigned_to ?? e.status}`,
              href: "/equipment",
              badge: e.status.toUpperCase(),
              badgeColor: "var(--accent)",
            })),
        ];

  useEffect(() => {
    setSelected(0);
  }, [query]);

  function handleKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelected((s) => Math.min(s + 1, results.length - 1));
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelected((s) => Math.max(s - 1, 0));
    }
    if (e.key === "Enter" && results[selected]) {
      navigate(results[selected].href);
      onClose();
    }
    if (e.key === "Escape") onClose();
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center pt-[10vh]"
      onClick={onClose}
    >
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: "var(--overlay)",
          backdropFilter: "blur(2px)",
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global search"
        className="relative w-full max-w-xl mx-4 rounded-none overflow-hidden"
        style={{
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          boxShadow: "var(--shadow-pop)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center gap-3 px-4 py-3.5"
          style={{ borderBottom: "1px solid var(--border)" }}
        >
          <Search
            className="w-4 h-4 flex-shrink-0"
            style={{ color: "var(--muted)" }}
          />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKey}
            placeholder={
              canManage
                ? "Search jobs, certificates, MFT gear, invoices, clients..."
                : "Search jobs, certificates, MFT gear..."
            }
            className="flex-1 bg-transparent text-sm focus:outline-none"
            style={{ color: "var(--ink)", fontFamily: "var(--font-body)" }}
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              aria-label="Clear search"
              style={{ color: "var(--muted-2)" }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd
            className="hidden md:flex items-center gap-0.5 px-1.5 py-0.5 rounded-none text-xs"
            style={{
              backgroundColor: "var(--surface-2)",
              color: "var(--muted)",
              border: "1px solid var(--border)",
              fontFamily: "'JetBrains Mono', monospace",
            }}
          >
            Esc
          </kbd>
        </div>

        {results.length > 0 && (
          <div className="max-h-80 overflow-y-auto py-1">
            {results.map((r, i) => {
              const Icon = TYPE_ICON[r.type];
              return (
                <button
                  key={r.id}
                  onClick={() => {
                    navigate(r.href);
                    onClose();
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors mx-1 rounded-none"
                  style={{
                    backgroundColor:
                      i === selected ? "var(--accent-bg)" : "transparent",
                    width: "calc(100% - 8px)",
                  }}
                  onMouseEnter={() => setSelected(i)}
                >
                  <div
                    className="w-8 h-8 rounded-none flex items-center justify-center flex-shrink-0"
                    style={{
                      backgroundColor:
                        i === selected
                          ? "var(--accent-bg)"
                          : "var(--surface-2)",
                    }}
                  >
                    <Icon
                      className="w-4 h-4"
                      style={{
                        color:
                          i === selected ? "var(--accent)" : "var(--muted)",
                      }}
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p
                      className="text-sm font-medium truncate"
                      style={{
                        color: "var(--ink)",
                        fontFamily: "var(--font-body)",
                      }}
                    >
                      {r.title}
                    </p>
                    <p
                      className="text-xs truncate mt-0.5"
                      style={{
                        color: "var(--muted)",
                        fontFamily: "'JetBrains Mono', monospace",
                      }}
                    >
                      {r.subtitle}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {r.badge && (
                      <span
                        className="text-xs px-1.5 py-0.5 rounded-none"
                        style={{
                          color: r.badgeColor,
                          backgroundColor: `color-mix(in srgb, ${r.badgeColor} 14%, transparent)`,
                          fontFamily: "'JetBrains Mono', monospace",
                        }}
                      >
                        {r.badge}
                      </span>
                    )}
                    <span
                      className="text-xs uppercase tracking-wider"
                      style={{
                        color: "var(--muted-2)",
                        fontFamily: "var(--font-heading)",
                      }}
                    >
                      {TYPE_LABEL[r.type]}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {q.length > 0 && results.length === 0 && (
          <div className="px-4 py-10 text-center">
            <p
              className="text-sm"
              style={{
                color: "var(--muted-2)",
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >
              No results for "{query}"
            </p>
          </div>
        )}

        {q.length === 0 && (
          <div className="px-3 py-3 flex gap-2">
            {(["jobs", "certificates", "equipment", "quotes"] as const).map(
              (page) => (
                <button
                  key={page}
                  onClick={() => {
                    navigate(`/${page}`);
                    onClose();
                  }}
                  className="flex-1 py-2 rounded-none text-xs uppercase tracking-wider transition-colors hover:bg-[var(--surface-2)]"
                  style={{
                    color: "var(--muted)",
                    border: "1px solid var(--border)",
                    fontFamily: "var(--font-heading)",
                  }}
                >
                  {page}
                </button>
              ),
            )}
          </div>
        )}
      </div>
    </div>
  );
}
