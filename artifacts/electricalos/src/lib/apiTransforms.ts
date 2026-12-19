import type {
  ClientRecord,
  JobRecord,
  CertificateRecord,
  QuoteRecord,
  InvoiceRecord,
  SubcontractorRecord,
  DocumentRecord,
  ScheduleEntryRecord,
  EquipmentRecord,
  RamsRecord as ApiRamsRecord,
  RateBookRecord,
} from "@workspace/api-client-react";
import type {
  CircuitTestRow,
  CISReturn,
  Client,
  ClientType,
  ComplianceScheduleItem,
  DistributionBoard,
  Job,
  Certificate,
  LineItem,
  Quote,
  Invoice,
  Subcontractor,
  Document,
  ScheduleEntry,
  Equipment,
  RamsRecord,
  RateBookEntry,
  Timesheet,
  PurchaseOrder,
} from "../types";

function mapLineItems(raw: unknown): LineItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((li: Record<string, any>, idx) => {
    const qty = Number(li.quantity ?? 1);
    const unitPrice = Number(li.unitPrice ?? li.unit_price ?? 0);
    return {
      id: String(li.id ?? `li-${idx + 1}`),
      description: String(li.description ?? ""),
      quantity: qty,
      unit: String(li.unit ?? "No"),
      unit_price: unitPrice,
      total: Number(li.total ?? Math.round(qty * unitPrice * 100) / 100),
    };
  });
}

function mapDistributionBoards(raw: unknown): DistributionBoard[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((b: Record<string, any>) => ({
    id: b.id,
    name: String(b.name ?? ""),
    location: b.location,
    supply_phase: b.supplyPhase ?? b.supply_phase,
    main_switch_type: b.mainSwitchType ?? b.main_switch_type,
    main_switch_rating_a:
      b.mainSwitchRatingA ?? b.main_switch_rating_a ?? undefined,
    zdb_ohms: b.zdbOhms ?? b.zdb_ohms ?? undefined,
    ipf_ka: b.ipfKa ?? b.ipf_ka ?? undefined,
  }));
}

function mapCircuits(raw: unknown): CircuitTestRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((c: Record<string, any>) => ({
    id: c.id,
    board_name: c.boardName ?? c.board_name,
    circuit_ref: String(c.circuitRef ?? c.circuit_ref ?? ""),
    description: String(c.description ?? ""),
    wiring_type: c.wiringType ?? c.wiring_type,
    ref_method: c.refMethod ?? c.ref_method,
    live_csa_mm2: c.liveCsaMm2 ?? c.live_csa_mm2,
    cpc_csa_mm2: c.cpcCsaMm2 ?? c.cpc_csa_mm2,
    ocpd_type: c.ocpdType ?? c.ocpd_type,
    ocpd_rating_a: c.ocpdRatingA ?? c.ocpd_rating_a ?? undefined,
    max_zs_ohms: c.maxZsOhms ?? c.max_zs_ohms ?? undefined,
    r1_plus_r2_ohms: c.r1PlusR2Ohms ?? c.r1_plus_r2_ohms ?? undefined,
    r1_ohms: c.r1Ohms ?? c.r1_ohms ?? undefined,
    rn_ohms: c.rnOhms ?? c.rn_ohms ?? undefined,
    r2_ohms: c.r2Ohms ?? c.r2_ohms ?? undefined,
    ir_live_earth_mohm: c.irLiveEarthMohm ?? c.ir_live_earth_mohm,
    ir_live_live_mohm: c.irLiveLiveMohm ?? c.ir_live_live_mohm,
    polarity_ok: c.polarityOk ?? c.polarity_ok ?? undefined,
    measured_zs_ohms: c.measuredZsOhms ?? c.measured_zs_ohms ?? undefined,
    rcd_type: c.rcdType ?? c.rcd_type,
    rcd_ma: c.rcdMa ?? c.rcd_ma ?? undefined,
    rcd_trip_ms: c.rcdTripMs ?? c.rcd_trip_ms ?? undefined,
    afdd_tested: c.afddTested ?? c.afdd_tested ?? undefined,
    result: c.result,
  }));
}

function mapSchedules(raw: unknown): ComplianceScheduleItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((s: Record<string, any>) => ({
    id: s.id,
    ref: String(s.ref ?? ""),
    location: String(s.location ?? ""),
    item_type: s.itemType ?? s.item_type,
    test_detail: s.testDetail ?? s.test_detail,
    reading: s.reading,
    status: s.status,
    notes: s.notes,
  }));
}

export function toPurchaseOrder(r: Record<string, any>): PurchaseOrder {
  return {
    id: r.id,
    po_number: r.poNumber,
    job_id: r.jobId ?? null,
    job_number: r.jobNumber ?? null,
    job_title: r.jobTitle ?? null,
    subcontractor_id: r.subcontractorId ?? null,
    supplier: r.supplier,
    description: r.description,
    amount: Number(r.amount ?? 0),
    vat_rate: r.vatRate != null ? Number(r.vatRate) : 0.2,
    reverse_charge: Boolean(r.reverseCharge),
    vat_amount: Number(r.vatAmount ?? 0),
    total_amount: Number(r.totalAmount ?? 0),
    line_items: mapLineItems(r.lineItems),
    status: r.status as PurchaseOrder["status"],
    order_date: r.orderDate,
    expected_delivery: r.expectedDelivery ?? null,
    delivery_date: r.deliveryDate ?? null,
    notes: r.notes ?? null,
    created_at: r.createdAt,
  };
}

export function toTimesheet(r: Record<string, any>): Timesheet {
  return {
    id: r.id,
    job_id: r.jobId ?? null,
    job_number: r.jobNumber ?? null,
    job_title: r.jobTitle ?? null,
    user_id: r.userId ?? null,
    worker_name: r.workerName,
    work_date: r.workDate,
    hours_worked: Number(r.hoursWorked ?? 8),
    overtime_hours: Number(r.overtimeHours ?? 0),
    day_rate: r.dayRate != null ? Number(r.dayRate) : null,
    cost: r.cost != null ? Number(r.cost) : null,
    description: r.description ?? null,
    status: (r.status as Timesheet["status"]) ?? "pending",
    approved_by: r.approvedBy ?? null,
    approved_at: r.approvedAt ?? null,
    query_reason: r.queryReason ?? null,
    created_by: r.createdBy ?? null,
    created_at: r.createdAt,
  };
}

export function toClient(r: ClientRecord): Client {
  const rec = r as unknown as Record<string, any>;
  return {
    id: r.id,
    company_name: r.companyName,
    client_type: (rec.clientType as ClientType) ?? "commercial",
    contact_name: r.contactName ?? null,
    email: r.email ?? null,
    phone: r.phone ?? null,
    address: r.address ?? null,
    billing_address: rec.billingAddress ?? null,
    payment_terms: rec.paymentTerms ?? null,
    cis_end_user: Boolean(rec.cisEndUser),
    vat_number: r.vatNumber ?? null,
    notes: r.notes ?? null,
    created_at: r.createdAt,
    total_jobs: r.totalJobs ?? 0,
    total_value: r.totalValue ?? 0,
  };
}

export function toJob(r: JobRecord): Job {
  return {
    id: r.id,
    job_number: r.jobNumber,
    title: r.title,
    client_id: r.clientId ?? null,
    client: r.clientName ? { company_name: r.clientName } : null,
    type: (r.type as Job["type"]) ?? null,
    site_address: r.siteAddress ?? null,
    value: r.value ?? null,
    start_date: r.startDate ?? null,
    end_date: r.endDate ?? null,
    status: r.status as Job["status"],
    progress_percent: r.progressPercent,
    description: r.description ?? null,
    created_at: r.createdAt,
    lead_electrician: r.leadElectrician ?? null,
    assigned_user_ids: Array.isArray(
      (r as unknown as Record<string, unknown>).assignedUserIds,
    )
      ? ((r as unknown as Record<string, unknown>).assignedUserIds as string[])
      : [],
    engineer_count: r.engineerCount ?? null,
    part_p_notifiable: r.partPNotifiable,
    dno_notification_ref: r.dnoNotificationRef ?? null,
    supply_type: r.supplyType ?? null,
    certificate_required: r.certificateRequired ?? null,
  };
}

export function toCertificate(r: CertificateRecord): Certificate {
  const rec = r as unknown as Record<string, any>;
  return {
    id: r.id,
    cert_number: r.certNumber,
    type: r.type as Certificate["type"],
    job_id: r.jobId ?? null,
    job_number: r.jobNumber ?? null,
    job_title: r.jobTitle ?? null,
    client_id: r.clientId ?? null,
    client_name: r.clientName ?? null,
    site_address: r.siteAddress ?? null,
    status: r.status as Certificate["status"],
    outcome: r.outcome as Certificate["outcome"],
    inspector_name: r.inspectorName ?? null,
    designer_name: rec.designerName ?? null,
    constructor_name: rec.constructorName ?? null,
    qs_name: r.qsName ?? null,
    test_equipment_id: r.testEquipmentId ?? null,
    test_equipment_name: r.testEquipmentName ?? null,
    test_equipment_serial: r.testEquipmentSerial ?? null,
    inspection_date: r.inspectionDate ?? null,
    next_inspection_date: r.nextInspectionDate ?? null,
    part_p_notifiable: r.partPNotifiable,
    part_p_notified: r.partPNotified,
    part_p_notified_date: r.partPNotifiedDate ?? null,
    part_p_ref: r.partPRef ?? null,
    supply_type: r.supplyType ?? null,
    earthing_arrangement: r.earthingArrangement ?? null,
    ze_value: r.zeValue ?? null,
    pfc_value: r.pfcValue ?? null,
    circuit_count: r.circuitCount ?? null,
    c1_count: r.c1Count,
    c2_count: r.c2Count,
    c3_count: r.c3Count,
    fi_count: r.fiCount,
    observations: (r.observations ?? []).map((o) => ({
      code: o.code as Certificate["observations"][number]["code"],
      item: o.item,
      location: o.location,
      regulation: o.regulation,
      recommendation: o.recommendation,
    })),
    distribution_boards: mapDistributionBoards(rec.distributionBoards),
    circuits: mapCircuits(rec.circuits),
    schedules: mapSchedules(rec.schedules),
    extent_and_limitations: rec.extentAndLimitations ?? null,
    notes: r.notes ?? null,
    created_at: r.createdAt,
  };
}

export function toQuote(r: QuoteRecord): Quote {
  const rec = r as unknown as Record<string, any>;
  return {
    id: r.id,
    quote_number: r.quoteNumber,
    client_id: r.clientId ?? null,
    client: r.clientName
      ? {
          company_name: r.clientName,
          address: rec.clientAddress ?? null,
        }
      : null,
    job_id: r.jobId ?? null,
    title: r.title ?? null,
    status: r.status as Quote["status"],
    subtotal: r.subtotal,
    vat_rate: rec.vatRate != null ? Number(rec.vatRate) : 0.2,
    reverse_charge: Boolean(rec.reverseCharge),
    vat_amount: r.vatAmount,
    total_amount: r.totalAmount,
    valid_until: r.validUntil ?? null,
    notes: r.notes ?? null,
    decline_reason: rec.declineReason ?? null,
    created_at: r.createdAt,
    sent_at: r.sentAt ?? null,
    line_items: mapLineItems(r.lineItems),
  };
}

export function toInvoice(r: InvoiceRecord): Invoice {
  const rec = r as unknown as Record<string, any>;
  return {
    id: r.id,
    invoice_number: r.invoiceNumber,
    client_id: r.clientId ?? null,
    client: r.clientName
      ? {
          company_name: r.clientName,
          address: rec.clientAddress ?? null,
        }
      : null,
    subcontractor_id: rec.subcontractorId ?? null,
    subcontractor_name: rec.subcontractorName ?? null,
    job_id: r.jobId ?? null,
    job: r.jobTitle ? { title: r.jobTitle } : null,
    quote_id: r.quoteId ?? null,
    subtotal: r.subtotal,
    labour_amount: rec.labourAmount != null ? Number(rec.labourAmount) : null,
    materials_amount:
      rec.materialsAmount != null ? Number(rec.materialsAmount) : null,
    vat_rate: rec.vatRate != null ? Number(rec.vatRate) : 0.2,
    reverse_charge: Boolean(rec.reverseCharge),
    vat_amount: r.vatAmount,
    total_amount: r.totalAmount,
    line_items: mapLineItems(rec.lineItems),
    status: r.status as Invoice["status"],
    issued_date: r.issuedDate,
    due_date: r.dueDate ?? null,
    paid_at: r.paidAt ?? null,
    notes: r.notes ?? null,
    created_at: r.createdAt,
    cis_deduction: r.cisDeduction ?? null,
  };
}

export function toSubcontractor(r: SubcontractorRecord): Subcontractor {
  const rec = r as unknown as Record<string, any>;
  return {
    id: r.id,
    company_name: r.companyName,
    contact_name: r.contactName ?? null,
    email: r.email ?? null,
    phone: r.phone ?? null,
    utr_number: r.utrNumber ?? null,
    cis_status: r.cisStatus as Subcontractor["cis_status"],
    cis_deduction_rate: r.cisDeductionRate,
    cis_verification_number: rec.cisVerificationNumber ?? null,
    cis_verified_at: rec.cisVerifiedAt ?? null,
    trade: r.trade ?? null,
    ecs_card_number: r.ecsCardNumber ?? null,
    ecs_card_expiry: r.ecsCardExpiry ?? null,
    eighteenth_edition: r.eighteenthEdition,
    testing_qual: r.testingQual ?? null,
    scheme_membership: r.schemeMembership ?? null,
    scheme_number: r.schemeNumber ?? null,
    public_liability_expiry: r.publicLiabilityExpiry ?? null,
    address: r.address ?? null,
    notes: r.notes ?? null,
    created_at: r.createdAt,
    active: r.active,
  };
}

export function toDocument(r: DocumentRecord): Document {
  return {
    id: r.id,
    name: r.name,
    type: r.type as Document["type"],
    status: r.status as Document["status"],
    expiry_date: r.expiryDate ?? null,
    issued_date: r.issuedDate ?? null,
    related_to: r.relatedTo as Document["related_to"],
    related_id: r.relatedId ?? null,
    related_name: r.relatedName ?? null,
    notes: r.notes ?? null,
    file_path: (r as any).filePath ?? null,
    visibility:
      ((r as unknown as Record<string, unknown>)
        .visibility as Document["visibility"]) ?? "manager",
    created_at: r.createdAt,
  };
}

export function toScheduleEntry(r: ScheduleEntryRecord): ScheduleEntry {
  return {
    id: r.id,
    job_id: r.jobId ?? null,
    job:
      r.jobNumber && r.jobTitle
        ? {
            job_number: r.jobNumber,
            title: r.jobTitle,
            client: r.clientName ? { company_name: r.clientName } : null,
          }
        : null,
    title: r.title,
    start_datetime: r.startDatetime,
    end_datetime: r.endDatetime,
    engineer_count: r.engineerCount,
    equipment_assigned: r.equipmentAssigned ?? null,
    lead_electrician: r.leadElectrician ?? null,
    notes: r.notes ?? null,
    type: r.type as ScheduleEntry["type"],
  };
}

export function toEquipment(r: EquipmentRecord): Equipment {
  return {
    id: r.id,
    name: r.name,
    serial_number: r.serialNumber ?? null,
    registration: r.registration ?? null,
    category: r.category,
    make: r.make ?? null,
    model: r.model ?? null,
    year: r.year ?? null,
    status: r.status as Equipment["status"],
    current_job_id: r.currentJobId ?? null,
    current_job: r.currentJobTitle ? { title: r.currentJobTitle } : null,
    assigned_to: r.assignedTo ?? null,
    calibration_due: r.calibrationDue ?? null,
    calibration_cert_no: r.calibrationCertNo ?? null,
    pat_due: r.patDue ?? null,
    service_due: r.serviceDue ?? null,
    mot_due: r.motDue ?? null,
    thorough_exam_due: r.thoroughExamDue ?? null,
    notes: r.notes ?? null,
    daily_rate: r.dailyRate ?? null,
    owned: r.owned,
  };
}

export function toRamsRecord(r: ApiRamsRecord): RamsRecord {
  const rec = r as unknown as Record<string, any>;
  return {
    id: r.id,
    job_id: r.jobId ?? null,
    job_title: r.jobTitle ?? null,
    title: r.title,
    activity: r.activity,
    risk_level: r.riskLevel as RamsRecord["risk_level"],
    status: r.status as RamsRecord["status"],
    hazards: (r.hazards ?? []).map((h) => ({
      hazard: h.hazard,
      who_at_risk: h.whoAtRisk ?? null,
      controls: h.controls ?? null,
      risk_before: h.riskBefore ?? null,
      risk_after: h.riskAfter ?? null,
    })),
    ppe: r.ppe ?? [],
    method_sequence: rec.methodSequence ?? null,
    emergency_procedure: rec.emergencyProcedure ?? null,
    live_work_permit_required: Boolean(rec.liveWorkPermitRequired),
    briefed_at: r.briefedAt ?? null,
    briefed_by: r.briefedBy ?? null,
    attendees: (r.attendees ?? []).map((a) => ({
      name: a.name,
      role: a.role ?? null,
      subcontractor_id: a.subcontractorId ?? null,
      acknowledged: a.acknowledged,
      acknowledged_at: a.acknowledgedAt ?? null,
    })),
    review_date: r.reviewDate ?? null,
    notes: r.notes ?? null,
    created_at: r.createdAt,
  };
}

export function toRateBookEntry(r: RateBookRecord): RateBookEntry {
  return {
    id: r.id,
    category: r.category,
    description: r.description,
    unit: r.unit,
    labour_rate: r.labourRate,
    material_rate: r.materialRate,
    equipment_rate: r.equipmentRate,
    total_rate: r.totalRate,
    notes: r.notes ?? null,
  };
}

export function toCisReturn(
  row: Record<string, unknown>,
  idx: number,
): CISReturn {
  const period = (row.period as string | null) ?? "";
  const taxMonth = period ? period.slice(0, 7) : "";
  return {
    id: `cis-${idx}-${taxMonth}`,
    tax_month: taxMonth,
    period_start: (row.period_start as string | null) ?? null,
    period_end: (row.period_end as string | null) ?? null,
    subcontractor_id: (row.subcontractor_id as string | null) ?? "",
    subcontractor_name: (row.company_name as string) ?? "—",
    utr: (row.utr_number as string | null) ?? null,
    cis_verification_number:
      (row.cis_verification_number as string | null) ?? null,
    materials_cost: Number(row.materials_cost ?? 0),
    labour_gross: Number(row.labour_gross ?? 0),
    gross_payment: Number(row.gross_payment ?? 0),
    deduction_rate: Number(row.cis_deduction_rate ?? 0),
    deduction_amount: Number(row.cis_deducted ?? 0),
    net_payment: Number(row.net_payment ?? 0),
    submitted: Boolean(row.submitted),
    submitted_at: (row.submitted_at as string | null) ?? null,
    hmrc_receipt_ref: (row.hmrc_receipt_ref as string | null) ?? null,
  };
}
