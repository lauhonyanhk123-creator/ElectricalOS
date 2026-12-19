import { useState } from "react";
import {
  Plus,
  ShieldCheck,
  AlertTriangle,
  X,
  ChevronRight,
  Trash2,
  FileDown,
  FilePlus2,
  CheckCircle2,
} from "lucide-react";
import { useLocation } from "wouter";
import { pdf } from "@react-pdf/renderer";
import { Panel } from "../components/ui/Panel";
import { Badge } from "../components/ui/Badge";
import { Btn } from "../components/ui/Btn";
import { EmptyState } from "../components/ui/EmptyState";
import { Modal, Field, Input, Select, Textarea } from "../components/ui/Modal";
import { StatCard } from "../components/ui/StatCard";
import { cn, formatDate, daysUntil } from "../lib/utils";
import { useApp } from "../store/AppContext";
import { useRole, isAtLeast } from "../hooks/useRole";
import {
  createCertificate,
  updateCertificate,
  deleteCertificate,
  createQuote,
} from "@workspace/api-client-react";
import { toCertificate, toQuote } from "../lib/apiTransforms";
import { CertificatePDF } from "../lib/pdf/CertificatePDF";
import { toast } from "sonner";
import type {
  Certificate,
  CertificateObservation,
  CertificateOutcome,
  CertificateStatus,
  CertificateType,
  CircuitTestRow,
  ComplianceScheduleItem,
  DistributionBoard,
  ObservationCode,
  RateBookEntry,
} from "../types";
import { useConfirm } from "../components/ui/ConfirmDialog";

const CERT_TYPE_OPTIONS: {
  value: CertificateType;
  label: string;
  short: string;
}[] = [
  {
    value: "eic",
    label: "Electrical Installation Certificate (EIC)",
    short: "EIC",
  },
  { value: "meiwc", label: "Minor Works (MEIWC)", short: "MEIWC" },
  { value: "eicr", label: "Condition Report (EICR)", short: "EICR" },
  { value: "bs5266", label: "Emergency Lighting (BS 5266)", short: "BS 5266" },
  { value: "bs5839", label: "Fire Alarm (BS 5839)", short: "BS 5839" },
  { value: "pat", label: "Portable Appliance Test (PAT)", short: "PAT" },
];

const CERT_SHORT: Record<string, string> = Object.fromEntries(
  CERT_TYPE_OPTIONS.map((t) => [t.value, t.short]),
);

const EARTHING_OPTIONS = ["TN-C-S", "TN-S", "TT", "IT", "Other"];
const OBSERVATION_CODES: ObservationCode[] = ["C1", "C2", "C3", "FI"];

const emptyObservation = (): CertificateObservation => ({
  code: "C2",
  item: "",
  location: "",
  regulation: "",
  recommendation: "",
});

const emptyBoard = (idx = 1): DistributionBoard => ({
  id: crypto.randomUUID(),
  name: `DB${idx}`,
  location: "",
  supply_phase: "Single-phase",
  main_switch_type: "100A Isolator",
  main_switch_rating_a: 100,
});

const emptyCircuit = (idx = 1): CircuitTestRow => ({
  id: crypto.randomUUID(),
  board_name: "DB1",
  circuit_ref: String(idx),
  description: "",
  wiring_type: "T&E",
  ref_method: "C",
  ocpd_type: "B",
  ocpd_rating_a: 32,
  polarity_ok: true,
  result: "pass",
});

const emptyScheduleItem = (idx = 1): ComplianceScheduleItem => ({
  id: crypto.randomUUID(),
  ref: String(idx),
  location: "",
  item_type: "",
  test_detail: "",
  reading: "",
  status: "pass",
});

function matchRateBookItem(
  obs: CertificateObservation,
  rateBook: RateBookEntry[],
): RateBookEntry | null {
  const haystack =
    `${obs.item} ${obs.recommendation ?? ""} ${obs.location ?? ""}`
      .toLowerCase()
      .trim();
  if (!haystack || rateBook.length === 0) return null;
  let best: RateBookEntry | null = null;
  let bestScore = 0;
  for (const r of rateBook) {
    const tokens = r.description
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3);
    const score = tokens.reduce(
      (s, tok) => (haystack.includes(tok) ? s + 1 : s),
      0,
    );
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return bestScore > 0 ? best : null;
}

const emptyForm = {
  type: "eicr" as CertificateType,
  job_id: "",
  client_id: "",
  site_address: "",
  status: "draft" as CertificateStatus,
  outcome: "satisfactory" as CertificateOutcome,
  inspector_name: "",
  designer_name: "",
  constructor_name: "",
  qs_name: "",
  test_equipment_id: "",
  test_equipment_serial: "",
  inspection_date: new Date().toISOString().split("T")[0],
  next_inspection_date: "",
  part_p_notifiable: false,
  part_p_notified: false,
  part_p_notified_date: "",
  part_p_ref: "",
  supply_type: "Single-phase 230V 100A",
  earthing_arrangement: "TN-C-S",
  ze_value: "",
  pfc_value: "",
  circuit_count: "",
  observations: [] as CertificateObservation[],
  distribution_boards: [] as DistributionBoard[],
  circuits: [] as CircuitTestRow[],
  schedules: [] as ComplianceScheduleItem[],
  extent_and_limitations: "",
  notes: "",
};

export function CertificatesPage() {
  const confirm = useConfirm();
  const { state, dispatch } = useApp();
  const { certificates, jobs, clients, equipment, rateBook, settings } = state;
  const role = useRole();
  const canManage = isAtLeast(role, "manager");
  const [, navigate] = useLocation();

  const [selected, setSelected] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState("all");
  const [outcomeFilter, setOutcomeFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Certificate | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [creatingQuote, setCreatingQuote] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const testInstruments = equipment.filter((e) =>
    [
      "mft_tester",
      "pat_tester",
      "thermal_camera",
      "earth_tester",
      "proving_unit",
      "clamp_meter",
    ].includes(e.category),
  );

  const filtered = certificates.filter((cert) => {
    if (typeFilter !== "all" && cert.type !== typeFilter) return false;
    if (outcomeFilter !== "all" && cert.outcome !== outcomeFilter) return false;
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return (
      cert.cert_number.toLowerCase().includes(q) ||
      (cert.site_address ?? "").toLowerCase().includes(q) ||
      (cert.client_name ?? "").toLowerCase().includes(q) ||
      (cert.job_number ?? "").toLowerCase().includes(q) ||
      (cert.inspector_name ?? "").toLowerCase().includes(q)
    );
  });

  const selectedCert = selected
    ? certificates.find((c) => c.id === selected)
    : null;

  function openNew() {
    setEditing(null);
    setForm({
      ...emptyForm,
      qs_name: settings.qualifyingSupervisor || "",
      test_equipment_id: testInstruments[0]?.id ?? "",
      test_equipment_serial: testInstruments[0]?.serial_number ?? "",
    });
    setShowModal(true);
  }

  function openEdit(cert: Certificate) {
    setEditing(cert);
    setForm({
      type: cert.type,
      job_id: cert.job_id ?? "",
      client_id: cert.client_id ?? "",
      site_address: cert.site_address ?? "",
      status: cert.status,
      outcome: cert.outcome,
      inspector_name: cert.inspector_name ?? "",
      designer_name: cert.designer_name ?? "",
      constructor_name: cert.constructor_name ?? "",
      qs_name: cert.qs_name ?? "",
      test_equipment_id: cert.test_equipment_id ?? "",
      test_equipment_serial: cert.test_equipment_serial ?? "",
      inspection_date: cert.inspection_date ?? "",
      next_inspection_date: cert.next_inspection_date ?? "",
      part_p_notifiable: cert.part_p_notifiable,
      part_p_notified: cert.part_p_notified,
      part_p_notified_date: cert.part_p_notified_date ?? "",
      part_p_ref: cert.part_p_ref ?? "",
      supply_type: cert.supply_type ?? "",
      earthing_arrangement: cert.earthing_arrangement ?? "TN-C-S",
      ze_value: cert.ze_value != null ? String(cert.ze_value) : "",
      pfc_value: cert.pfc_value != null ? String(cert.pfc_value) : "",
      circuit_count:
        cert.circuit_count != null ? String(cert.circuit_count) : "",
      observations: cert.observations.map((o) => ({ ...o })),
      distribution_boards: (cert.distribution_boards ?? []).map((b) => ({
        ...b,
      })),
      circuits: (cert.circuits ?? []).map((c) => ({ ...c })),
      schedules: (cert.schedules ?? []).map((s) => ({ ...s })),
      extent_and_limitations: cert.extent_and_limitations ?? "",
      notes: cert.notes ?? "",
    });
    setShowModal(true);
  }

  function handleJobSelect(jobId: string) {
    const job = jobs.find((j) => j.id === jobId);
    setForm((f) => ({
      ...f,
      job_id: jobId,
      client_id: job?.client_id ?? f.client_id,
      site_address: job?.site_address ?? f.site_address,
      part_p_notifiable: job ? job.part_p_notifiable : f.part_p_notifiable,
      inspector_name: f.inspector_name || job?.lead_electrician || "",
    }));
  }

  function handleInstrumentSelect(equipId: string) {
    const eq = equipment.find((e) => e.id === equipId);
    setForm((f) => ({
      ...f,
      test_equipment_id: equipId,
      test_equipment_serial: eq?.serial_number ?? "",
    }));
  }

  function addObservation() {
    setForm((f) => ({
      ...f,
      outcome: f.outcome === "satisfactory" ? "unsatisfactory" : f.outcome,
      observations: [...f.observations, emptyObservation()],
    }));
  }

  function updateObservation(
    idx: number,
    patch: Partial<CertificateObservation>,
  ) {
    setForm((f) => ({
      ...f,
      observations: f.observations.map((o, i) =>
        i === idx ? { ...o, ...patch } : o,
      ),
    }));
  }

  function removeObservation(idx: number) {
    setForm((f) => ({
      ...f,
      observations: f.observations.filter((_, i) => i !== idx),
    }));
  }

  function addBoard() {
    setForm((f) => ({
      ...f,
      distribution_boards: [
        ...f.distribution_boards,
        emptyBoard(f.distribution_boards.length + 1),
      ],
    }));
  }

  function addCircuit() {
    setForm((f) => ({
      ...f,
      circuits: [...f.circuits, emptyCircuit(f.circuits.length + 1)],
    }));
  }

  function addScheduleItem() {
    setForm((f) => ({
      ...f,
      schedules: [...f.schedules, emptyScheduleItem(f.schedules.length + 1)],
    }));
  }

  async function handleSave() {
    if (form.status === "issued" && !canManage) {
      toast.error(
        "Only a manager or Qualifying Supervisor can formally issue a certificate. Save as draft instead.",
      );
      return;
    }

    const cleanObs = form.observations
      .filter((o) => o.item.trim())
      .map((o) => ({
        code: o.code,
        item: o.item.trim(),
        location: o.location?.trim() || undefined,
        regulation: o.regulation?.trim() || undefined,
        recommendation: o.recommendation?.trim() || undefined,
      }));
    const hasUnsatisfactoryObs = cleanObs.some(
      (o) => o.code === "C1" || o.code === "C2" || o.code === "FI",
    );
    if (hasUnsatisfactoryObs && form.outcome === "satisfactory") {
      toast.error(
        "BS 7671 requires an Unsatisfactory outcome whenever C1, C2, or FI observations are recorded.",
      );
      return;
    }

    if (form.status === "issued") {
      if (!form.site_address.trim()) {
        toast.error("Site address is required before issuing a certificate");
        return;
      }
      if (!form.inspector_name.trim()) {
        toast.error("Inspector name is required before issuing a certificate");
        return;
      }
      if (!chosenModalInstrument) {
        toast.error(
          "Select a calibrated test instrument before issuing a certificate",
        );
        return;
      }
      if (
        chosenModalInstrument &&
        chosenCalDays !== null &&
        chosenCalDays <= 0
      ) {
        toast.error(
          `Cannot issue certificate with expired calibration on ${chosenModalInstrument.name}`,
        );
        return;
      }
      if (
        form.type === "pat" &&
        chosenModalInstrument &&
        chosenModalInstrument.category !== "pat_tester" &&
        chosenModalInstrument.category !== "mft_tester"
      ) {
        toast.error(
          "Select a PAT tester or multifunctional tester before issuing a PAT certificate",
        );
        return;
      }
    }

    const cleanBoards = form.distribution_boards
      .filter((b) => b.name.trim())
      .map((b) => ({
        id: b.id,
        name: b.name.trim(),
        location: b.location?.trim() || undefined,
        supplyPhase: b.supply_phase?.trim() || undefined,
        mainSwitchType: b.main_switch_type?.trim() || undefined,
        mainSwitchRatingA:
          b.main_switch_rating_a != null
            ? Number(b.main_switch_rating_a)
            : undefined,
        zdbOhms: b.zdb_ohms != null ? Number(b.zdb_ohms) : undefined,
        ipfKa: b.ipf_ka != null ? Number(b.ipf_ka) : undefined,
      }));
    const cleanCircuits = form.circuits
      .filter((c) => c.circuit_ref.trim() && c.description.trim())
      .map((c) => ({
        id: c.id,
        boardName: c.board_name?.trim() || undefined,
        circuitRef: c.circuit_ref.trim(),
        description: c.description.trim(),
        wiringType: c.wiring_type?.trim() || undefined,
        refMethod: c.ref_method?.trim() || undefined,
        liveCsaMm2: c.live_csa_mm2?.trim() || undefined,
        cpcCsaMm2: c.cpc_csa_mm2?.trim() || undefined,
        ocpdType: c.ocpd_type?.trim() || undefined,
        ocpdRatingA:
          c.ocpd_rating_a != null ? Number(c.ocpd_rating_a) : undefined,
        maxZsOhms: c.max_zs_ohms != null ? Number(c.max_zs_ohms) : undefined,
        r1PlusR2Ohms:
          c.r1_plus_r2_ohms != null ? Number(c.r1_plus_r2_ohms) : undefined,
        irLiveEarthMohm: c.ir_live_earth_mohm?.trim() || undefined,
        irLiveLiveMohm: c.ir_live_live_mohm?.trim() || undefined,
        polarityOk: c.polarity_ok,
        measuredZsOhms:
          c.measured_zs_ohms != null ? Number(c.measured_zs_ohms) : undefined,
        rcdType: c.rcd_type?.trim() || undefined,
        rcdMa: c.rcd_ma != null ? Number(c.rcd_ma) : undefined,
        rcdTripMs: c.rcd_trip_ms != null ? Number(c.rcd_trip_ms) : undefined,
        afddTested: c.afdd_tested,
        result: c.result,
      }));
    const cleanSchedules = form.schedules
      .filter((s) => s.ref.trim() && s.location.trim())
      .map((s) => ({
        id: s.id,
        ref: s.ref.trim(),
        location: s.location.trim(),
        itemType: s.item_type?.trim() || undefined,
        testDetail: s.test_detail?.trim() || undefined,
        reading: s.reading?.trim() || undefined,
        status: s.status,
        notes: s.notes?.trim() || undefined,
      }));

    const droppedRows =
      form.observations.length -
      cleanObs.length +
      (form.distribution_boards.length - cleanBoards.length) +
      (form.circuits.length - cleanCircuits.length) +
      (form.schedules.length - cleanSchedules.length);
    if (droppedRows > 0) {
      toast.warning(
        `${droppedRows} incomplete row(s) missing required fields were omitted`,
      );
    }

    setSaving(true);
    try {
      const payload = {
        type: form.type,
        jobId: form.job_id || undefined,
        clientId: form.client_id || undefined,
        siteAddress: form.site_address.trim() || undefined,
        status: form.status,
        outcome: form.outcome,
        inspectorName: form.inspector_name.trim() || undefined,
        designerName: form.designer_name.trim() || undefined,
        constructorName: form.constructor_name.trim() || undefined,
        qsName: form.qs_name.trim() || undefined,
        testEquipmentId: form.test_equipment_id || undefined,
        testEquipmentSerial: form.test_equipment_serial.trim() || undefined,
        inspectionDate: form.inspection_date || undefined,
        nextInspectionDate: form.next_inspection_date || undefined,
        partPNotifiable: form.part_p_notifiable,
        partPNotified: form.part_p_notified,
        partPNotifiedDate: form.part_p_notified_date || undefined,
        partPRef: form.part_p_ref.trim() || undefined,
        supplyType: form.supply_type.trim() || undefined,
        earthingArrangement: form.earthing_arrangement || undefined,
        zeValue: form.ze_value ? parseFloat(form.ze_value) : undefined,
        pfcValue: form.pfc_value ? parseFloat(form.pfc_value) : undefined,
        circuitCount: form.circuit_count
          ? parseInt(form.circuit_count, 10)
          : cleanCircuits.length > 0
            ? cleanCircuits.length
            : undefined,
        observations: cleanObs,
        distributionBoards: cleanBoards,
        circuits: cleanCircuits,
        schedules: cleanSchedules,
        extentAndLimitations: form.extent_and_limitations.trim() || undefined,
        notes: form.notes.trim() || undefined,
      };
      if (editing) {
        const res = await updateCertificate(editing.id, payload as any);
        const mapped = toCertificate(res);
        dispatch({
          type: "UPDATE_CERTIFICATE",
          id: editing.id,
          updates: mapped,
        });
        toast.success(`Updated ${mapped.cert_number}`);
      } else {
        const res = await createCertificate(payload as any);
        const mapped = toCertificate(res);
        dispatch({ type: "ADD_CERTIFICATE", certificate: mapped });
        setSelected(mapped.id);
        toast.success(`Created ${mapped.cert_number}`);
      }
      setShowModal(false);
    } catch (err) {
      console.error(err);
      toast.error(
        err instanceof Error ? err.message : "Failed to save certificate",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleMarkPartPNotified(cert: Certificate) {
    try {
      const today = new Date().toISOString().split("T")[0];
      const res = await updateCertificate(cert.id, {
        partPNotified: true,
        partPNotifiedDate: cert.part_p_notified_date ?? today,
      });
      dispatch({
        type: "UPDATE_CERTIFICATE",
        id: cert.id,
        updates: toCertificate(res),
      });
      toast.success("Part P notification marked complete");
    } catch {
      toast.error("Failed to update Part P status");
    }
  }

  async function handleDownloadPdf(cert: Certificate) {
    setExportingPdf(true);
    try {
      const blob = await pdf(
        <CertificatePDF certificate={cert} company={settings} />,
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${cert.cert_number}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error(err);
      toast.error("Failed to generate certificate PDF");
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleCreateRemedialQuote(cert: Certificate) {
    if (!canManage) {
      toast.error("Only managers or admins can generate remedial quotes");
      return;
    }
    const mandatory = cert.observations.filter(
      (o) => o.code === "C1" || o.code === "C2" || o.code === "FI",
    );
    const advisory = cert.observations.filter((o) => o.code === "C3");
    const itemsToQuote = mandatory.length > 0 ? mandatory : advisory;

    const lineItems =
      itemsToQuote.length > 0
        ? itemsToQuote.map((obs) => {
            const matchedRate = matchRateBookItem(obs, rateBook);
            return {
              description: `Remedial (${obs.code}): ${obs.item}${obs.location ? ` — ${obs.location}` : ""}`,
              quantity: 1,
              unit: matchedRate?.unit ?? "Sum",
              unitPrice:
                matchedRate?.total_rate ??
                (obs.code === "C1" ? 280 : obs.code === "C2" ? 220 : 120),
            };
          })
        : [
            {
              description: `Electrical remedial works arising from ${cert.cert_number}`,
              quantity: 1,
              unit: "Sum",
              unitPrice: 350,
            },
          ];

    const c3Note =
      mandatory.length > 0 && advisory.length > 0
        ? ` Advisory C3 improvements noted separately (not included in mandatory total): ${advisory.map((o) => o.item).join("; ")}.`
        : "";

    setCreatingQuote(true);
    try {
      const validUntil = new Date(Date.now() + 30 * 86400_000)
        .toISOString()
        .split("T")[0];
      const created = await createQuote({
        clientId: cert.client_id ?? undefined,
        jobId: cert.job_id ?? undefined,
        title: `Remedial Works — ${cert.cert_number}${cert.site_address ? ` (${cert.site_address})` : ""}`,
        status: "draft",
        validUntil,
        notes: `Generated from unsatisfactory ${cert.type.toUpperCase()} ${cert.cert_number}. Mandatory safety items: ${cert.c1_count} C1, ${cert.c2_count} C2, ${cert.fi_count} FI.${c3Note}`,
        lineItems,
      } as any);
      dispatch({ type: "ADD_QUOTE", quote: toQuote(created) });
      toast.success(`Draft remedial quote ${created.quoteNumber} created`);
      navigate("/quotes");
    } catch (err) {
      console.error(err);
      toast.error("Failed to create remedial quote");
    } finally {
      setCreatingQuote(false);
    }
  }

  async function handleDelete(cert: Certificate) {
    if (
      !(await confirm(`Delete ${cert.cert_number}? This cannot be undone.`))
    ) {
      return;
    }
    try {
      await deleteCertificate(cert.id);
      dispatch({ type: "REMOVE_CERTIFICATE", id: cert.id });
      if (selected === cert.id) setSelected(null);
      toast.success("Certificate deleted");
    } catch {
      toast.error("Failed to delete certificate");
    }
  }

  const chosenModalInstrument = equipment.find(
    (e) => e.id === form.test_equipment_id,
  );
  const chosenCalDays = daysUntil(chosenModalInstrument?.calibration_due);

  const issuedCount = certificates.filter((c) => c.status === "issued").length;
  const unsatCount = certificates.filter(
    (c) => c.outcome === "unsatisfactory",
  ).length;
  const partPPendingCount = certificates.filter(
    (c) => c.part_p_notifiable && !c.part_p_notified,
  ).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Certificates"
          value={certificates.length}
          sub={`${issuedCount} formally issued`}
          accent
        />
        <StatCard
          label="Unsatisfactory"
          value={unsatCount}
          sub="EICRs requiring remedial works"
          danger={unsatCount > 0}
        />
        <StatCard
          label="Part P Pending"
          value={partPPendingCount}
          sub="Notifiable jobs awaiting scheme filing"
          danger={partPPendingCount > 0}
        />
        <StatCard
          label="C1 / C2 Open Items"
          value={certificates.reduce(
            (s, c) =>
              s +
              (c.outcome === "unsatisfactory" ? c.c1_count + c.c2_count : 0),
            0,
          )}
          sub="Across unsatisfactory reports"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex border flex-wrap"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
          >
            {[{ value: "all", short: "All" }, ...CERT_TYPE_OPTIONS].map((t) => (
              <button
                key={t.value}
                onClick={() => setTypeFilter(t.value)}
                className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition-colors"
                style={{
                  fontFamily: "var(--font-heading)",
                  backgroundColor:
                    typeFilter === t.value ? "var(--ink-navy)" : "transparent",
                  color: typeFilter === t.value ? "#ffffff" : "var(--muted)",
                }}
              >
                {t.short}
              </button>
            ))}
          </div>

          <Select
            value={outcomeFilter}
            onChange={(e) => setOutcomeFilter(e.target.value)}
            className="w-40 py-1.5 text-xs"
          >
            <option value="all">All Outcomes</option>
            <option value="satisfactory">Satisfactory</option>
            <option value="unsatisfactory">Unsatisfactory</option>
            <option value="na">N/A</option>
          </Select>

          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter cert #, address, inspector..."
            className="w-60 py-1.5 text-xs"
          />
        </div>

        <Btn onClick={openNew}>
          <Plus className="w-4 h-4" />
          New Certificate
        </Btn>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div
          className={cn(
            selectedCert ? "lg:col-span-7" : "lg:col-span-12",
            "min-w-0",
          )}
        >
          <Panel
            title="BS 7671 & Compliance Certificates"
            badge={filtered.length}
            noPad
          >
            {filtered.length === 0 ? (
              <EmptyState
                icon={ShieldCheck}
                title="No electrical certificates logged"
                description="Log EIC, Minor Works (MEIWC), EICR, BS 5266 Emergency Lighting, BS 5839 Fire Alarm, and PAT certificates linked to calibrated test gear."
                primaryLabel="New Certificate"
                onPrimary={openNew}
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
                      <th className="py-2.5 px-3">Certificate</th>
                      <th className="py-2.5 px-3">Client & Installation</th>
                      <th className="py-2.5 px-3">Observations</th>
                      <th
                        className={cn(
                          "py-2.5 px-3",
                          selectedCert && "hidden xl:table-cell",
                        )}
                      >
                        Part P
                      </th>
                      <th className="py-2.5 px-3">Outcome</th>
                      <th className="py-2.5 px-3 w-8"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((cert) => {
                      const isSel = cert.id === selected;
                      return (
                        <tr
                          key={cert.id}
                          onClick={() => setSelected(isSel ? null : cert.id)}
                          className="cursor-pointer transition-colors hover:bg-[var(--surface-2)]"
                          style={{
                            borderBottom: "1px solid var(--border)",
                            backgroundColor: isSel
                              ? "var(--accent-bg)"
                              : undefined,
                          }}
                        >
                          <td className="py-3 px-3">
                            <div className="font-mono text-xs font-bold text-[var(--accent-hover)]">
                              {cert.cert_number}
                            </div>
                            <div className="text-[11px] uppercase text-[var(--muted)] mt-0.5">
                              {CERT_SHORT[cert.type] ?? cert.type} ·{" "}
                              {cert.status}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div
                              className={cn(
                                "font-semibold text-[var(--ink)] truncate",
                                selectedCert
                                  ? "max-w-[170px]"
                                  : "max-w-[260px]",
                              )}
                            >
                              {cert.site_address || cert.job_title || "—"}
                            </div>
                            <div className="text-xs text-[var(--muted)] truncate">
                              {cert.client_name || "—"}
                              {cert.job_number ? ` · ${cert.job_number}` : ""}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex flex-wrap gap-1">
                              {cert.c1_count > 0 && (
                                <Badge
                                  status="C1"
                                  label={`C1:${cert.c1_count}`}
                                />
                              )}
                              {cert.c2_count > 0 && (
                                <Badge
                                  status="C2"
                                  label={`C2:${cert.c2_count}`}
                                />
                              )}
                              {cert.c3_count > 0 && (
                                <Badge
                                  status="C3"
                                  label={`C3:${cert.c3_count}`}
                                />
                              )}
                              {cert.fi_count > 0 && (
                                <Badge
                                  status="FI"
                                  label={`FI:${cert.fi_count}`}
                                />
                              )}
                              {cert.observations.length === 0 && (
                                <span className="text-xs text-[var(--muted)]">
                                  None
                                </span>
                              )}
                            </div>
                          </td>
                          <td
                            className={cn(
                              "py-3 px-3 text-xs",
                              selectedCert && "hidden xl:table-cell",
                            )}
                          >
                            {!cert.part_p_notifiable ? (
                              <span className="text-[var(--muted)]">N/A</span>
                            ) : cert.part_p_notified ? (
                              <Badge status="valid" label="Notified" />
                            ) : (
                              <Badge status="expiring_soon" label="Pending" />
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <Badge status={cert.outcome} />
                          </td>
                          <td className="py-3 px-3 text-right text-[var(--muted)]">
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

        {selectedCert && (
          <div className="lg:col-span-5">
            <Panel
              title={selectedCert.cert_number}
              badge={CERT_SHORT[selectedCert.type] ?? selectedCert.type}
              actions={
                <button
                  onClick={() => setSelected(null)}
                  className="el-icon-btn text-[var(--muted)] hover:bg-[var(--surface-2)]"
                  aria-label="Close certificate details"
                >
                  <X className="w-4 h-4" />
                </button>
              }
            >
              <div className="space-y-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge status={selectedCert.status} />
                    <Badge status={selectedCert.outcome} />
                  </div>
                  <div className="flex items-center gap-2">
                    <Btn
                      size="sm"
                      variant="outline"
                      onClick={() => handleDownloadPdf(selectedCert)}
                      loading={exportingPdf}
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      PDF
                    </Btn>
                    <Btn
                      size="sm"
                      variant="outline"
                      disabled={selectedCert.status === "issued" && !canManage}
                      title={
                        selectedCert.status === "issued" && !canManage
                          ? "Issued certificates are locked; ask a manager to amend"
                          : "Edit certificate"
                      }
                      onClick={() => openEdit(selectedCert)}
                    >
                      Edit
                    </Btn>
                    {canManage && (
                      <Btn
                        size="sm"
                        variant="danger"
                        onClick={() => handleDelete(selectedCert)}
                        aria-label="Delete certificate"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Btn>
                    )}
                  </div>
                </div>

                {selectedCert.outcome === "unsatisfactory" && canManage && (
                  <div
                    className="p-3 border flex items-center justify-between gap-3"
                    style={{
                      backgroundColor: "var(--danger-bg)",
                      borderColor: "rgba(185,28,28,0.35)",
                    }}
                  >
                    <div className="text-xs">
                      <div
                        className="font-bold uppercase"
                        style={{ color: "var(--danger-ink)" }}
                      >
                        Unsatisfactory Report
                      </div>
                      <div className="text-[var(--ink-2)]">
                        Turn {selectedCert.c1_count} C1 /{" "}
                        {selectedCert.c2_count} C2
                        {" / "}
                        {selectedCert.fi_count} FI codes directly into a client
                        remedial quote.
                      </div>
                    </div>
                    <Btn
                      size="sm"
                      onClick={() => handleCreateRemedialQuote(selectedCert)}
                      loading={creatingQuote}
                      className="whitespace-nowrap shrink-0"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      Remedial Quote
                    </Btn>
                  </div>
                )}

                <div
                  className="grid grid-cols-2 gap-3 p-3 border text-xs"
                  style={{
                    borderColor: "var(--border)",
                    backgroundColor: "var(--surface-2)",
                  }}
                >
                  <div>
                    <div className="text-[11px] uppercase text-[var(--muted)]">
                      Client / Job
                    </div>
                    <div className="font-semibold">
                      {selectedCert.client_name || "—"}
                    </div>
                    <div className="text-[var(--muted)] font-mono">
                      {selectedCert.job_number || "No linked job"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase text-[var(--muted)]">
                      Site Address
                    </div>
                    <div className="font-semibold">
                      {selectedCert.site_address || "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase text-[var(--muted)]">
                      Supply & Earthing
                    </div>
                    <div>{selectedCert.supply_type || "—"}</div>
                    <div className="font-mono text-[var(--muted)]">
                      {selectedCert.earthing_arrangement || "—"}
                      {selectedCert.ze_value != null
                        ? ` · Ze ${selectedCert.ze_value}Ω`
                        : ""}
                      {selectedCert.pfc_value != null
                        ? ` · PFC ${selectedCert.pfc_value}kA`
                        : ""}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase text-[var(--muted)]">
                      Inspection Dates
                    </div>
                    <div className="font-mono">
                      Tested: {formatDate(selectedCert.inspection_date)}
                    </div>
                    <div className="font-mono text-[var(--muted)]">
                      Next: {formatDate(selectedCert.next_inspection_date)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase text-[var(--muted)]">
                      Inspector / QS
                    </div>
                    <div>{selectedCert.inspector_name || "—"}</div>
                    <div className="text-[var(--muted)]">
                      QS: {selectedCert.qs_name || "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase text-[var(--muted)]">
                      Test Instrument
                    </div>
                    <div>{selectedCert.test_equipment_name || "—"}</div>
                    <div className="font-mono text-[var(--muted)]">
                      S/N: {selectedCert.test_equipment_serial || "—"}
                    </div>
                  </div>
                </div>

                {selectedCert.part_p_notifiable && (
                  <div
                    className="p-3 border flex items-center justify-between gap-2 text-xs"
                    style={{ borderColor: "var(--border)" }}
                  >
                    <div>
                      <span className="font-semibold">
                        Part P Notification:{" "}
                      </span>
                      {selectedCert.part_p_notified ? (
                        <span className="text-[var(--success)] font-mono">
                          Filed{" "}
                          {selectedCert.part_p_ref
                            ? `(${selectedCert.part_p_ref})`
                            : ""}{" "}
                          {formatDate(selectedCert.part_p_notified_date)}
                        </span>
                      ) : (
                        <span className="text-[var(--warning-ink)]">
                          Pending scheme upload (within 30 days)
                        </span>
                      )}
                    </div>
                    {!selectedCert.part_p_notified && canManage && (
                      <Btn
                        size="sm"
                        variant="outline"
                        onClick={() => handleMarkPartPNotified(selectedCert)}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mark Notified
                      </Btn>
                    )}
                  </div>
                )}

                {(selectedCert.distribution_boards?.length ?? 0) > 0 && (
                  <div>
                    <h4
                      className="text-xs font-bold uppercase tracking-wider text-[var(--muted)] mb-2"
                      style={{ fontFamily: "var(--font-heading)" }}
                    >
                      Distribution Boards (
                      {selectedCert.distribution_boards!.length})
                    </h4>
                    <div className="space-y-1.5">
                      {selectedCert.distribution_boards!.map((b, i) => (
                        <div
                          key={b.id ?? i}
                          className="p-2.5 border text-xs flex items-center justify-between gap-2"
                          style={{ borderColor: "var(--border)" }}
                        >
                          <div>
                            <span className="font-semibold">{b.name}</span>
                            {b.location && (
                              <span className="text-[var(--muted)]">
                                {" "}
                                · {b.location}
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-[var(--muted)]">
                            {b.supply_phase || "—"}
                            {b.zdb_ohms != null ? ` · Zdb ${b.zdb_ohms}Ω` : ""}
                            {b.ipf_ka != null ? ` · Ipf ${b.ipf_ka}kA` : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(selectedCert.circuits?.length ?? 0) > 0 && (
                  <div>
                    <h4
                      className="text-xs font-bold uppercase tracking-wider text-[var(--muted)] mb-2"
                      style={{ fontFamily: "var(--font-heading)" }}
                    >
                      Circuit Test Results ({selectedCert.circuits!.length})
                    </h4>
                    <div
                      className="overflow-x-auto border"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <table className="w-full text-left text-[11px]">
                        <thead>
                          <tr
                            style={{
                              backgroundColor: "var(--surface-2)",
                              borderBottom: "1px solid var(--border)",
                            }}
                          >
                            <th className="py-1.5 px-2">Cct</th>
                            <th className="py-1.5 px-2">Description</th>
                            <th className="py-1.5 px-2 font-mono">OCPD</th>
                            <th className="py-1.5 px-2 font-mono">R1+R2</th>
                            <th className="py-1.5 px-2 font-mono">IR L-E</th>
                            <th className="py-1.5 px-2 font-mono">Zs</th>
                            <th className="py-1.5 px-2">Result</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedCert.circuits!.map((c, i) => (
                            <tr
                              key={c.id ?? i}
                              style={{
                                borderBottom: "1px solid var(--surface-3)",
                              }}
                            >
                              <td className="py-1.5 px-2 font-mono font-semibold">
                                {c.board_name ? `${c.board_name}/` : ""}
                                {c.circuit_ref}
                              </td>
                              <td className="py-1.5 px-2">{c.description}</td>
                              <td className="py-1.5 px-2 font-mono">
                                {c.ocpd_type || ""}
                                {c.ocpd_rating_a ? `${c.ocpd_rating_a}A` : ""}
                              </td>
                              <td className="py-1.5 px-2 font-mono">
                                {c.r1_plus_r2_ohms != null
                                  ? `${c.r1_plus_r2_ohms}Ω`
                                  : "—"}
                              </td>
                              <td className="py-1.5 px-2 font-mono">
                                {c.ir_live_earth_mohm || "—"}
                              </td>
                              <td className="py-1.5 px-2 font-mono">
                                {c.measured_zs_ohms != null
                                  ? `${c.measured_zs_ohms}Ω`
                                  : "—"}
                              </td>
                              <td className="py-1.5 px-2 uppercase font-bold">
                                {c.result || "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {(selectedCert.schedules?.length ?? 0) > 0 && (
                  <div>
                    <h4
                      className="text-xs font-bold uppercase tracking-wider text-[var(--muted)] mb-2"
                      style={{ fontFamily: "var(--font-heading)" }}
                    >
                      Schedule Items ({selectedCert.schedules!.length})
                    </h4>
                    <div className="space-y-1.5">
                      {selectedCert.schedules!.map((s, i) => (
                        <div
                          key={s.id ?? i}
                          className="p-2 border text-xs flex justify-between gap-2"
                          style={{ borderColor: "var(--border)" }}
                        >
                          <span>
                            <strong>{s.ref}</strong> · {s.location}
                            {s.item_type ? ` (${s.item_type})` : ""}
                          </span>
                          <span className="font-mono uppercase">
                            {s.status || "—"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <h4
                    className="text-xs font-bold uppercase tracking-wider text-[var(--muted)] mb-2"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    Observations ({selectedCert.observations.length})
                  </h4>
                  {selectedCert.observations.length === 0 ? (
                    <p className="text-xs text-[var(--muted)] p-3 border">
                      No C1, C2, C3, or FI observations recorded.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {selectedCert.observations.map((obs, i) => (
                        <div
                          key={i}
                          className="p-3 border text-xs space-y-1"
                          style={{ borderColor: "var(--border)" }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Badge status={obs.code} />
                            {obs.regulation && (
                              <span className="font-mono text-[11px] text-[var(--muted)]">
                                BS 7671 Reg {obs.regulation}
                              </span>
                            )}
                          </div>
                          <div className="font-semibold text-[var(--ink)]">
                            {obs.item}
                          </div>
                          {obs.location && (
                            <div className="text-[var(--muted)]">
                              Location: {obs.location}
                            </div>
                          )}
                          {obs.recommendation && (
                            <div className="text-[var(--ink-2)]">
                              Action: {obs.recommendation}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {selectedCert.extent_and_limitations && (
                  <div
                    className="p-3 text-xs border"
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "var(--surface-2)",
                    }}
                  >
                    <div className="font-bold uppercase text-[10px] text-[var(--muted)] mb-1">
                      Extent & Limitations
                    </div>
                    {selectedCert.extent_and_limitations}
                  </div>
                )}

                {selectedCert.notes && (
                  <div
                    className="p-3 text-xs border"
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "var(--surface-2)",
                    }}
                  >
                    {selectedCert.notes}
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
          editing ? `Edit ${editing.cert_number}` : "New Electrical Certificate"
        }
        wide
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Certificate Type" required>
              <Select
                value={form.type}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    type: e.target.value as CertificateType,
                  }))
                }
              >
                {CERT_TYPE_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Status">
              <Select
                value={form.status}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    status: e.target.value as CertificateStatus,
                  }))
                }
              >
                <option value="draft">Draft</option>
                <option value="issued">Issued</option>
                <option value="superseded">Superseded</option>
              </Select>
            </Field>
            <Field label="Overall Outcome">
              <Select
                value={form.outcome}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    outcome: e.target.value as CertificateOutcome,
                  }))
                }
              >
                <option value="satisfactory">Satisfactory</option>
                <option value="unsatisfactory">Unsatisfactory</option>
                <option value="na">N/A</option>
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Linked Job">
              <Select
                value={form.job_id}
                onChange={(e) => handleJobSelect(e.target.value)}
              >
                <option value="">None</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.job_number} — {j.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Client">
              <Select
                value={form.client_id}
                onChange={(e) =>
                  setForm((f) => ({ ...f, client_id: e.target.value }))
                }
              >
                <option value="">None</option>
                {clients.map((cl) => (
                  <option key={cl.id} value={cl.id}>
                    {cl.company_name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Installation / Site Address">
            <Input
              value={form.site_address}
              onChange={(e) =>
                setForm((f) => ({ ...f, site_address: e.target.value }))
              }
              placeholder="Address of electrical installation tested"
            />
          </Field>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <Field label="Earthing">
              <Select
                value={form.earthing_arrangement}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    earthing_arrangement: e.target.value,
                  }))
                }
              >
                {EARTHING_OPTIONS.map((ea) => (
                  <option key={ea} value={ea}>
                    {ea}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="col-span-2">
              <Field label="Supply Type">
                <Input
                  value={form.supply_type}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, supply_type: e.target.value }))
                  }
                  placeholder="Single-phase 230V 100A"
                />
              </Field>
            </div>
            <Field label="Ze (Ω)">
              <Input
                type="number"
                step="0.01"
                value={form.ze_value}
                onChange={(e) =>
                  setForm((f) => ({ ...f, ze_value: e.target.value }))
                }
                placeholder="0.21"
              />
            </Field>
            <Field label="PFC (kA)">
              <Input
                type="number"
                step="0.1"
                value={form.pfc_value}
                onChange={(e) =>
                  setForm((f) => ({ ...f, pfc_value: e.target.value }))
                }
                placeholder="1.9"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Circuits Tested">
              <Input
                type="number"
                value={form.circuit_count}
                onChange={(e) =>
                  setForm((f) => ({ ...f, circuit_count: e.target.value }))
                }
                placeholder="10"
              />
            </Field>
            <Field label="Inspection Date">
              <Input
                type="date"
                value={form.inspection_date}
                onChange={(e) =>
                  setForm((f) => ({ ...f, inspection_date: e.target.value }))
                }
              />
            </Field>
            <Field label="Next Inspection Due">
              <Input
                type="date"
                value={form.next_inspection_date}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    next_inspection_date: e.target.value,
                  }))
                }
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Testing Electrician / Inspector">
              <Input
                value={form.inspector_name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, inspector_name: e.target.value }))
                }
                placeholder="e.g. Ben Mercer"
              />
            </Field>
            <Field label="Qualifying Supervisor (QS)">
              <Input
                value={form.qs_name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, qs_name: e.target.value }))
                }
                placeholder="e.g. Ben Mercer"
              />
            </Field>
          </div>

          {(form.type === "eic" || form.type === "meiwc") && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Designer Name (EIC Part 1)">
                <Input
                  value={form.designer_name}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, designer_name: e.target.value }))
                  }
                  placeholder="BS 7671 Designer"
                />
              </Field>
              <Field label="Constructor Name (EIC Part 2)">
                <Input
                  value={form.constructor_name}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, constructor_name: e.target.value }))
                  }
                  placeholder="BS 7671 Constructor"
                />
              </Field>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Calibrated Test Instrument">
              <Select
                value={form.test_equipment_id}
                onChange={(e) => handleInstrumentSelect(e.target.value)}
              >
                <option value="">Select instrument...</option>
                {testInstruments.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.name}
                    {eq.calibration_due ? ` (Cal ${eq.calibration_due})` : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Instrument Serial No.">
              <Input
                value={form.test_equipment_serial}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    test_equipment_serial: e.target.value,
                  }))
                }
                placeholder="Auto-filled from test gear register"
              />
            </Field>
          </div>

          {chosenCalDays !== null && chosenCalDays <= 21 && (
            <div
              className="p-2.5 border text-xs flex items-center gap-2"
              style={{
                backgroundColor:
                  chosenCalDays <= 0 ? "var(--danger-bg)" : "var(--warning-bg)",
                borderColor:
                  chosenCalDays <= 0 ? "var(--danger)" : "var(--warning)",
                color:
                  chosenCalDays <= 0
                    ? "var(--danger-ink)"
                    : "var(--warning-ink)",
              }}
            >
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>
                {chosenCalDays <= 0
                  ? `Selected test instrument calibration EXPIRED ${Math.abs(chosenCalDays)} days ago. Verify calibration before issuing BS 7671 certificate.`
                  : `Selected test instrument UKAS calibration is due in ${chosenCalDays} days.`}
              </span>
            </div>
          )}

          <div
            className="p-3 border space-y-3"
            style={{ borderColor: "var(--border)" }}
          >
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.part_p_notifiable}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      part_p_notifiable: e.target.checked,
                    }))
                  }
                />
                Part P Notifiable (Domestic Dwelling)
              </label>
              {form.part_p_notifiable && (
                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.part_p_notified}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        part_p_notified: e.target.checked,
                      }))
                    }
                  />
                  Notification Filed
                </label>
              )}
            </div>
            {form.part_p_notifiable && form.part_p_notified && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Scheme Notification Ref">
                  <Input
                    value={form.part_p_ref}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, part_p_ref: e.target.value }))
                    }
                    placeholder="e.g. NICEIC-BC-8841"
                  />
                </Field>
                <Field label="Date Notified">
                  <Input
                    type="date"
                    value={form.part_p_notified_date}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        part_p_notified_date: e.target.value,
                      }))
                    }
                  />
                </Field>
              </div>
            )}
          </div>

          {(form.type === "eic" ||
            form.type === "eicr" ||
            form.type === "meiwc") && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span
                    className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    Distribution Boards
                  </span>
                  <Btn size="sm" variant="outline" onClick={addBoard}>
                    <Plus className="w-3.5 h-3.5" /> Add Board
                  </Btn>
                </div>
                {form.distribution_boards.map((b, idx) => (
                  <div
                    key={b.id ?? idx}
                    className="p-2.5 border grid grid-cols-2 sm:grid-cols-6 gap-2 items-center"
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "var(--surface-2)",
                    }}
                  >
                    <Input
                      placeholder="Board (DB1)"
                      value={b.name}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          distribution_boards: f.distribution_boards.map(
                            (x, i) =>
                              i === idx ? { ...x, name: e.target.value } : x,
                          ),
                        }))
                      }
                    />
                    <Input
                      placeholder="Location"
                      value={b.location ?? ""}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          distribution_boards: f.distribution_boards.map(
                            (x, i) =>
                              i === idx
                                ? { ...x, location: e.target.value }
                                : x,
                          ),
                        }))
                      }
                    />
                    <Input
                      placeholder="Main switch"
                      value={b.main_switch_type ?? ""}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          distribution_boards: f.distribution_boards.map(
                            (x, i) =>
                              i === idx
                                ? { ...x, main_switch_type: e.target.value }
                                : x,
                          ),
                        }))
                      }
                    />
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="Zdb (Ω)"
                      value={b.zdb_ohms ?? ""}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          distribution_boards: f.distribution_boards.map(
                            (x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    zdb_ohms: e.target.value
                                      ? Number(e.target.value)
                                      : undefined,
                                  }
                                : x,
                          ),
                        }))
                      }
                    />
                    <Input
                      type="number"
                      step="0.1"
                      placeholder="Ipf (kA)"
                      value={b.ipf_ka ?? ""}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          distribution_boards: f.distribution_boards.map(
                            (x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    ipf_ka: e.target.value
                                      ? Number(e.target.value)
                                      : undefined,
                                  }
                                : x,
                          ),
                        }))
                      }
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          distribution_boards: f.distribution_boards.filter(
                            (_, i) => i !== idx,
                          ),
                        }))
                      }
                      className="el-icon-btn text-[var(--danger)] justify-self-end"
                      aria-label="Remove board"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span
                    className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    Circuit Test Schedule ({form.circuits.length})
                  </span>
                  <Btn size="sm" variant="outline" onClick={addCircuit}>
                    <Plus className="w-3.5 h-3.5" /> Add Circuit
                  </Btn>
                </div>
                {form.circuits.map((c, idx) => (
                  <div
                    key={c.id ?? idx}
                    className="p-2.5 border space-y-2"
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "var(--surface-2)",
                    }}
                  >
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-center">
                      <Input
                        placeholder="Board (DB1)"
                        value={c.board_name ?? ""}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            circuits: f.circuits.map((x, i) =>
                              i === idx
                                ? { ...x, board_name: e.target.value }
                                : x,
                            ),
                          }))
                        }
                      />
                      <Input
                        placeholder="Cct Ref (1)"
                        value={c.circuit_ref}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            circuits: f.circuits.map((x, i) =>
                              i === idx
                                ? { ...x, circuit_ref: e.target.value }
                                : x,
                            ),
                          }))
                        }
                      />
                      <div className="col-span-2">
                        <Input
                          placeholder="Circuit description (e.g. Ring Final)"
                          value={c.description}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              circuits: f.circuits.map((x, i) =>
                                i === idx
                                  ? { ...x, description: e.target.value }
                                  : x,
                              ),
                            }))
                          }
                        />
                      </div>
                      <Input
                        placeholder="OCPD Type (B/C)"
                        value={c.ocpd_type ?? ""}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            circuits: f.circuits.map((x, i) =>
                              i === idx
                                ? { ...x, ocpd_type: e.target.value }
                                : x,
                            ),
                          }))
                        }
                      />
                      <div className="flex items-center gap-1">
                        <Input
                          type="number"
                          placeholder="In (A)"
                          value={c.ocpd_rating_a ?? ""}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              circuits: f.circuits.map((x, i) =>
                                i === idx
                                  ? {
                                      ...x,
                                      ocpd_rating_a: e.target.value
                                        ? Number(e.target.value)
                                        : undefined,
                                    }
                                  : x,
                              ),
                            }))
                          }
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              circuits: f.circuits.filter((_, i) => i !== idx),
                            }))
                          }
                          className="el-icon-btn text-[var(--danger)]"
                          aria-label="Remove circuit"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-center">
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="R1+R2 (Ω)"
                        value={c.r1_plus_r2_ohms ?? ""}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            circuits: f.circuits.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    r1_plus_r2_ohms: e.target.value
                                      ? Number(e.target.value)
                                      : undefined,
                                  }
                                : x,
                            ),
                          }))
                        }
                      />
                      <Input
                        placeholder="IR L-E (MΩ)"
                        value={c.ir_live_earth_mohm ?? ""}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            circuits: f.circuits.map((x, i) =>
                              i === idx
                                ? { ...x, ir_live_earth_mohm: e.target.value }
                                : x,
                            ),
                          }))
                        }
                      />
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="Max Zs (Ω)"
                        value={c.max_zs_ohms ?? ""}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            circuits: f.circuits.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    max_zs_ohms: e.target.value
                                      ? Number(e.target.value)
                                      : undefined,
                                  }
                                : x,
                            ),
                          }))
                        }
                      />
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="Meas Zs (Ω)"
                        value={c.measured_zs_ohms ?? ""}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            circuits: f.circuits.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    measured_zs_ohms: e.target.value
                                      ? Number(e.target.value)
                                      : undefined,
                                  }
                                : x,
                            ),
                          }))
                        }
                      />
                      <Input
                        type="number"
                        step="1"
                        placeholder="RCD (ms)"
                        value={c.rcd_trip_ms ?? ""}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            circuits: f.circuits.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    rcd_trip_ms: e.target.value
                                      ? Number(e.target.value)
                                      : undefined,
                                  }
                                : x,
                            ),
                          }))
                        }
                      />
                      <Select
                        value={c.result ?? "pass"}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            circuits: f.circuits.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    result: e.target
                                      .value as CircuitTestRow["result"],
                                  }
                                : x,
                            ),
                          }))
                        }
                      >
                        <option value="pass">Pass</option>
                        <option value="fail">Fail</option>
                        <option value="lim">LIM</option>
                        <option value="na">N/A</option>
                      </Select>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(form.type === "bs5266" ||
            form.type === "bs5839" ||
            form.type === "pat") && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span
                  className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]"
                  style={{ fontFamily: "var(--font-heading)" }}
                >
                  {form.type === "pat"
                    ? "PAT Appliance Schedule"
                    : form.type === "bs5266"
                      ? "Emergency Lighting Luminaire Schedule"
                      : "Fire Alarm Device / Zone Schedule"}
                </span>
                <Btn size="sm" variant="outline" onClick={addScheduleItem}>
                  <Plus className="w-3.5 h-3.5" /> Add Item
                </Btn>
              </div>
              {form.schedules.map((s, idx) => (
                <div
                  key={s.id ?? idx}
                  className="p-2.5 border grid grid-cols-2 sm:grid-cols-6 gap-2 items-center"
                  style={{
                    borderColor: "var(--border)",
                    backgroundColor: "var(--surface-2)",
                  }}
                >
                  <Input
                    placeholder="Ref"
                    value={s.ref}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        schedules: f.schedules.map((x, i) =>
                          i === idx ? { ...x, ref: e.target.value } : x,
                        ),
                      }))
                    }
                  />
                  <Input
                    placeholder="Location"
                    value={s.location}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        schedules: f.schedules.map((x, i) =>
                          i === idx ? { ...x, location: e.target.value } : x,
                        ),
                      }))
                    }
                  />
                  <Input
                    placeholder="Item / Type"
                    value={s.item_type ?? ""}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        schedules: f.schedules.map((x, i) =>
                          i === idx ? { ...x, item_type: e.target.value } : x,
                        ),
                      }))
                    }
                  />
                  <Input
                    placeholder="Test detail / reading"
                    value={s.reading ?? ""}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        schedules: f.schedules.map((x, i) =>
                          i === idx ? { ...x, reading: e.target.value } : x,
                        ),
                      }))
                    }
                  />
                  <Select
                    value={s.status ?? "pass"}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        schedules: f.schedules.map((x, i) =>
                          i === idx
                            ? {
                                ...x,
                                status: e.target
                                  .value as ComplianceScheduleItem["status"],
                              }
                            : x,
                        ),
                      }))
                    }
                  >
                    <option value="pass">Pass</option>
                    <option value="fail">Fail</option>
                    <option value="na">N/A</option>
                  </Select>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        schedules: f.schedules.filter((_, i) => i !== idx),
                      }))
                    }
                    className="el-icon-btn text-[var(--danger)] justify-self-end"
                    aria-label="Remove schedule item"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span
                className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                BS 7671 Observations (C1 / C2 / C3 / FI)
              </span>
              <Btn size="sm" variant="outline" onClick={addObservation}>
                <Plus className="w-3.5 h-3.5" />
                Add Observation
              </Btn>
            </div>
            {form.observations.map((obs, idx) => (
              <div
                key={idx}
                className="p-3 border space-y-2"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface-2)",
                }}
              >
                <div className="flex items-center gap-2">
                  <Select
                    value={obs.code}
                    onChange={(e) =>
                      updateObservation(idx, {
                        code: e.target.value as ObservationCode,
                      })
                    }
                    className="w-24"
                  >
                    {OBSERVATION_CODES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                  <Input
                    value={obs.location ?? ""}
                    onChange={(e) =>
                      updateObservation(idx, { location: e.target.value })
                    }
                    placeholder="Location / Circuit (e.g. DB1 Way 3)"
                    className="flex-1"
                  />
                  <Input
                    value={obs.regulation ?? ""}
                    onChange={(e) =>
                      updateObservation(idx, { regulation: e.target.value })
                    }
                    placeholder="Reg (e.g. 411.3.3)"
                    className="w-28"
                  />
                  <button
                    type="button"
                    onClick={() => removeObservation(idx)}
                    className="el-icon-btn text-[var(--danger)]"
                    aria-label="Remove observation"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <Input
                  value={obs.item}
                  onChange={(e) =>
                    updateObservation(idx, { item: e.target.value })
                  }
                  placeholder="Observation description"
                />
                <Input
                  value={obs.recommendation ?? ""}
                  onChange={(e) =>
                    updateObservation(idx, { recommendation: e.target.value })
                  }
                  placeholder="Remedial recommendation"
                />
              </div>
            ))}
          </div>

          <Field label="Extent & Limitations (BS 7671 Section D)">
            <Textarea
              value={form.extent_and_limitations}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  extent_and_limitations: e.target.value,
                }))
              }
              placeholder="Agreed extent, operational limitations (e.g. live commercial circuits excluded)..."
            />
          </Field>

          <Field label="Inspector Notes">
            <Textarea
              value={form.notes}
              onChange={(e) =>
                setForm((f) => ({ ...f, notes: e.target.value }))
              }
              placeholder="Additional testing observations or remedial notes..."
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <Btn variant="outline" onClick={() => setShowModal(false)}>
              Cancel
            </Btn>
            <Btn onClick={handleSave} loading={saving}>
              {editing ? "Save Certificate" : "Create Certificate"}
            </Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
}
