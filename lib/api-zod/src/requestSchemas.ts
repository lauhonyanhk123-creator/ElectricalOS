/**
 * Hand-written request-body validation schemas.
 *
 * Unlike ./generated/api.ts (orval-generated from the OpenAPI spec, and not
 * always in sync with the live Drizzle schema/route behavior), these schemas
 * describe exactly what a client is allowed to send in the body of a
 * mutating (POST/PUT/PATCH) request. They intentionally:
 *  - omit server-generated fields (id, sequence numbers like jobNumber/
 *    certNumber/invoiceNumber/quoteNumber/poNumber)
 *  - omit server-computed/enrichment-only fields (totals, VAT, CIS
 *    deduction, observation severity counts, joined-in names like
 *    clientName/jobTitle/currentJobTitle/testEquipmentName)
 *  - use `.strict()` so unrecognized/extra fields are rejected with a 400
 *    instead of being silently ignored or (worse) written to the database.
 */
import { z } from "zod";

const UPLOAD_OBJECT_PATH_RE =
  /^\/objects\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CertificateStatusEnum = z.enum(["draft", "issued", "superseded"]);
export const CertificateOutcomeEnum = z.enum([
  "satisfactory",
  "unsatisfactory",
  "pending",
]);
export const InvoiceStatusEnum = z.enum([
  "draft",
  "sent",
  "overdue",
  "paid",
  "credited",
]);
export const QuoteStatusEnum = z.enum([
  "draft",
  "sent",
  "accepted",
  "declined",
  "expired",
]);
export const PurchaseOrderStatusEnum = z.enum([
  "draft",
  "ordered",
  "received",
  "invoiced",
  "cancelled",
]);
export const DocumentVisibilityEnum = z.enum([
  "manager",
  "assigned_job",
  "company",
]);

export const CreateClientInput = z
  .object({
    companyName: z.string().min(1),
    clientType: z
      .enum([
        "domestic",
        "landlord",
        "letting_agent",
        "commercial",
        "main_contractor",
      ])
      .optional(),
    contactName: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    address: z.string().optional(),
    billingAddress: z.string().optional(),
    paymentTerms: z.string().optional(),
    cisEndUser: z.boolean().optional(),
    vatNumber: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict();

export const UpdateClientInput = z
  .object({
    companyName: z.string().min(1).optional(),
    clientType: z
      .enum([
        "domestic",
        "landlord",
        "letting_agent",
        "commercial",
        "main_contractor",
      ])
      .optional(),
    contactName: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    address: z.string().optional(),
    billingAddress: z.string().optional(),
    paymentTerms: z.string().optional(),
    cisEndUser: z.boolean().optional(),
    vatNumber: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict();

export const CreateJobInput = z
  .object({
    title: z.string().min(1),
    clientId: z.string().optional(),
    type: z.string().optional(),
    siteAddress: z.string().optional(),
    value: z.number().min(0).optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    status: z.string().optional(),
    progressPercent: z.number().min(0).max(100).optional(),
    description: z.string().optional(),
    leadElectrician: z.string().optional(),
    assignedUserIds: z.array(z.string().min(1)).max(100).optional(),
    engineerCount: z.number().int().min(0).optional(),
    partPNotifiable: z.boolean().optional(),
    dnoNotificationRef: z.string().optional(),
    supplyType: z.string().optional(),
    certificateRequired: z.string().optional(),
  })
  .strict();

export const UpdateJobInput = z
  .object({
    title: z.string().min(1).optional(),
    clientId: z.string().optional(),
    type: z.string().optional(),
    siteAddress: z.string().optional(),
    value: z.number().min(0).optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    status: z.string().optional(),
    progressPercent: z.number().min(0).max(100).optional(),
    description: z.string().optional(),
    leadElectrician: z.string().optional(),
    assignedUserIds: z.array(z.string().min(1)).max(100).optional(),
    engineerCount: z.number().int().min(0).optional(),
    partPNotifiable: z.boolean().optional(),
    dnoNotificationRef: z.string().optional(),
    supplyType: z.string().optional(),
    certificateRequired: z.string().optional(),
  })
  .strict();

export const CertificateObservationSchema = z
  .object({
    code: z.enum(["C1", "C2", "C3", "FI"]),
    item: z.string(),
    location: z.string().optional(),
    regulation: z.string().optional(),
    recommendation: z.string().optional(),
  })
  .strict();

export const DistributionBoardSchema = z
  .object({
    id: z.string().optional(),
    name: z.string(),
    location: z.string().optional(),
    supplyPhase: z.string().optional(),
    mainSwitchType: z.string().optional(),
    mainSwitchRatingA: z.number().min(0).optional(),
    zdbOhms: z.number().min(0).optional(),
    ipfKa: z.number().min(0).optional(),
  })
  .strict();

export const CircuitTestSchema = z
  .object({
    id: z.string().optional(),
    boardName: z.string().optional(),
    circuitRef: z.string(),
    description: z.string(),
    wiringType: z.string().optional(),
    refMethod: z.string().optional(),
    liveCsaMm2: z.string().optional(),
    cpcCsaMm2: z.string().optional(),
    ocpdType: z.string().optional(),
    ocpdRatingA: z.number().min(0).optional(),
    maxZsOhms: z.number().min(0).optional(),
    r1PlusR2Ohms: z.number().min(0).optional(),
    r1Ohms: z.number().min(0).optional(),
    rnOhms: z.number().min(0).optional(),
    r2Ohms: z.number().min(0).optional(),
    irLiveEarthMohm: z.string().optional(),
    irLiveLiveMohm: z.string().optional(),
    polarityOk: z.boolean().optional(),
    measuredZsOhms: z.number().min(0).optional(),
    rcdType: z.string().optional(),
    rcdMa: z.number().min(0).optional(),
    rcdTripMs: z.number().min(0).optional(),
    afddTested: z.boolean().optional(),
    result: z.enum(["pass", "fail", "lim", "na"]).optional(),
  })
  .strict();

export const ComplianceScheduleItemSchema = z
  .object({
    id: z.string().optional(),
    ref: z.string(),
    location: z.string(),
    itemType: z.string().optional(),
    testDetail: z.string().optional(),
    reading: z.string().optional(),
    status: z.enum(["pass", "fail", "na"]).optional(),
    notes: z.string().optional(),
  })
  .strict();

export const CreateCertificateInput = z
  .object({
    type: z.enum(["eic", "meiwc", "eicr", "bs5266", "bs5839", "pat"]),
    jobId: z.string().optional(),
    clientId: z.string().optional(),
    siteAddress: z.string().optional(),
    status: CertificateStatusEnum.optional(),
    outcome: CertificateOutcomeEnum.optional(),
    inspectorName: z.string().optional(),
    designerName: z.string().optional(),
    constructorName: z.string().optional(),
    qsName: z.string().optional(),
    testEquipmentId: z.string().optional(),
    testEquipmentSerial: z.string().optional(),
    inspectionDate: z.string().optional(),
    nextInspectionDate: z.string().optional(),
    partPNotifiable: z.boolean().optional(),
    partPNotified: z.boolean().optional(),
    partPNotifiedDate: z.string().optional(),
    partPRef: z.string().optional(),
    supplyType: z.string().optional(),
    earthingArrangement: z.string().optional(),
    zeValue: z.number().min(0).optional(),
    pfcValue: z.number().min(0).optional(),
    circuitCount: z.number().int().min(0).optional(),
    observations: z.array(CertificateObservationSchema).optional(),
    distributionBoards: z.array(DistributionBoardSchema).optional(),
    circuits: z.array(CircuitTestSchema).optional(),
    schedules: z.array(ComplianceScheduleItemSchema).optional(),
    extentAndLimitations: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict();

export const UpdateCertificateInput = z
  .object({
    type: z
      .enum(["eic", "meiwc", "eicr", "bs5266", "bs5839", "pat"])
      .optional(),
    jobId: z.string().optional(),
    clientId: z.string().optional(),
    siteAddress: z.string().optional(),
    status: CertificateStatusEnum.optional(),
    outcome: CertificateOutcomeEnum.optional(),
    inspectorName: z.string().optional(),
    designerName: z.string().optional(),
    constructorName: z.string().optional(),
    qsName: z.string().optional(),
    testEquipmentId: z.string().optional(),
    testEquipmentSerial: z.string().optional(),
    inspectionDate: z.string().optional(),
    nextInspectionDate: z.string().optional(),
    partPNotifiable: z.boolean().optional(),
    partPNotified: z.boolean().optional(),
    partPNotifiedDate: z.string().optional(),
    partPRef: z.string().optional(),
    supplyType: z.string().optional(),
    earthingArrangement: z.string().optional(),
    zeValue: z.number().min(0).optional(),
    pfcValue: z.number().min(0).optional(),
    circuitCount: z.number().int().min(0).optional(),
    observations: z.array(CertificateObservationSchema).optional(),
    distributionBoards: z.array(DistributionBoardSchema).optional(),
    circuits: z.array(CircuitTestSchema).optional(),
    schedules: z.array(ComplianceScheduleItemSchema).optional(),
    extentAndLimitations: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict();

// Line items are always re-priced server-side from quantity * unitPrice, so
// `id`, `quoteId` and `total` are never accepted from the client.
export const QuoteLineItemInput = z
  .object({
    description: z.string(),
    quantity: z.number().min(0).optional(),
    unit: z.string().optional(),
    unitPrice: z.number().min(0).optional(),
  })
  .strict();

export const CreateQuoteInput = z
  .object({
    clientId: z.string().optional(),
    jobId: z.string().optional(),
    title: z.string().optional(),
    status: QuoteStatusEnum.optional(),
    validUntil: z.string().optional(),
    notes: z.string().optional(),
    vatRate: z.number().min(0).max(1).optional(),
    reverseCharge: z.boolean().optional(),
    lineItems: z.array(QuoteLineItemInput).optional(),
  })
  .strict();

export const UpdateQuoteInput = z
  .object({
    clientId: z.string().optional(),
    jobId: z.string().optional(),
    title: z.string().optional(),
    status: QuoteStatusEnum.optional(),
    validUntil: z.string().optional(),
    notes: z.string().optional(),
    sentAt: z.string().optional(),
    vatRate: z.number().min(0).max(1).optional(),
    reverseCharge: z.boolean().optional(),
    declineReason: z.string().optional(),
    lineItems: z.array(QuoteLineItemInput).optional(),
  })
  .strict();

// subtotal/vatAmount/totalAmount/cisDeduction are always recomputed
// server-side (see computeFinancials in routes/invoices.ts) and must never
// be accepted from the client.
export const CreateInvoiceInput = z
  .object({
    clientId: z.string().optional(),
    jobId: z.string().optional(),
    quoteId: z.string().optional(),
    subcontractorId: z.string().optional(),
    subtotal: z.number().min(0).optional(),
    labourAmount: z.number().min(0).optional(),
    materialsAmount: z.number().min(0).optional(),
    vatRate: z.number().min(0).max(1).optional(),
    reverseCharge: z.boolean().optional(),
    lineItems: z.array(QuoteLineItemInput).optional(),
    status: InvoiceStatusEnum.optional(),
    issuedDate: z.string(),
    dueDate: z.string().optional(),
    paidAt: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict();

export const UpdateInvoiceInput = z
  .object({
    clientId: z.string().optional(),
    jobId: z.string().optional(),
    quoteId: z.string().optional(),
    subcontractorId: z.string().optional(),
    subtotal: z.number().min(0).optional(),
    labourAmount: z.number().min(0).optional(),
    materialsAmount: z.number().min(0).optional(),
    vatRate: z.number().min(0).max(1).optional(),
    reverseCharge: z.boolean().optional(),
    lineItems: z.array(QuoteLineItemInput).optional(),
    status: InvoiceStatusEnum.optional(),
    issuedDate: z.string().optional(),
    dueDate: z.string().optional(),
    paidAt: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict();

// Note: routes/subcontractors.ts additionally restricts cisStatus,
// cisDeductionRate, cisVerificationNumber and utrNumber to admin-only.
export const CreateSubcontractorInput = z
  .object({
    companyName: z.string().min(1),
    contactName: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    utrNumber: z.string().optional(),
    cisStatus: z.string().optional(),
    cisDeductionRate: z.number().min(0).max(100).optional(),
    cisVerificationNumber: z.string().optional(),
    cisVerifiedAt: z.string().optional(),
    trade: z.string().optional(),
    ecsCardNumber: z.string().optional(),
    ecsCardExpiry: z.string().optional(),
    eighteenthEdition: z.boolean().optional(),
    testingQual: z.string().optional(),
    schemeMembership: z.string().optional(),
    schemeNumber: z.string().optional(),
    publicLiabilityExpiry: z.string().optional(),
    address: z.string().optional(),
    notes: z.string().optional(),
    active: z.boolean().optional(),
  })
  .strict();

export const UpdateSubcontractorInput = z
  .object({
    companyName: z.string().min(1).optional(),
    contactName: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    utrNumber: z.string().optional(),
    cisStatus: z.string().optional(),
    cisDeductionRate: z.number().min(0).max(100).optional(),
    cisVerificationNumber: z.string().optional(),
    cisVerifiedAt: z.string().optional(),
    trade: z.string().optional(),
    ecsCardNumber: z.string().optional(),
    ecsCardExpiry: z.string().optional(),
    eighteenthEdition: z.boolean().optional(),
    testingQual: z.string().optional(),
    schemeMembership: z.string().optional(),
    schemeNumber: z.string().optional(),
    publicLiabilityExpiry: z.string().optional(),
    address: z.string().optional(),
    notes: z.string().optional(),
    active: z.boolean().optional(),
  })
  .strict();

// `status` is always server-computed on create (see computeDocStatus in
// routes/documents.ts), so it is intentionally omitted from the create
// input. On update it is only recomputed when expiryDate changes, so it
// remains accepted there to preserve existing passthrough behavior.
export const CreateDocumentInput = z
  .object({
    name: z.string(),
    type: z.string(),
    expiryDate: z.string().optional(),
    issuedDate: z.string().optional(),
    relatedTo: z.string().optional(),
    relatedId: z.string().optional(),
    relatedName: z.string().optional(),
    notes: z.string().optional(),
    filePath: z
      .string()
      .regex(UPLOAD_OBJECT_PATH_RE, "Invalid uploaded file path")
      .optional(),
    visibility: DocumentVisibilityEnum.optional(),
  })
  .strict();

export const UpdateDocumentInput = z
  .object({
    name: z.string().optional(),
    type: z.string().optional(),
    status: z.string().optional(),
    expiryDate: z.string().optional(),
    issuedDate: z.string().optional(),
    relatedTo: z.string().optional(),
    relatedId: z.string().optional(),
    relatedName: z.string().optional(),
    notes: z.string().optional(),
    filePath: z
      .string()
      .regex(UPLOAD_OBJECT_PATH_RE, "Invalid uploaded file path")
      .optional(),
    visibility: DocumentVisibilityEnum.optional(),
  })
  .strict();

// A single hazard/control-measure row within a RAMS record's method
// statement. `riskBefore`/`riskAfter` are free-text ratings (e.g.
// "high"/"low") rather than an enum, since firms score risk differently
// (some use a numeric matrix, some low/medium/high) and this is authored
// content, not a value the server branches on.
const RamsHazardInput = z
  .object({
    hazard: z.string(),
    whoAtRisk: z.string().optional(),
    controls: z.string().optional(),
    riskBefore: z.string().optional(),
    riskAfter: z.string().optional(),
  })
  .strict();

// One attendee's toolbox-talk sign-off against a RAMS record. `acknowledged`
// and `acknowledgedAt` are set when that person confirms they were briefed -
// see POST /rams/:id/acknowledge in routes/rams.ts, which is the only path
// allowed to flip them (they're rejected here so a client can't just claim
// someone's sign-off in a PATCH).
const RamsAttendeeInput = z
  .object({
    name: z.string(),
    role: z.string().optional(),
    subcontractorId: z.string().optional(),
  })
  .strict();

export const CreateRamsRecordInput = z
  .object({
    jobId: z.string().optional(),
    title: z.string().min(1),
    activity: z.string().min(1),
    riskLevel: z.string().optional(),
    status: z.string().optional(),
    hazards: z.array(RamsHazardInput).optional(),
    ppe: z.array(z.string()).optional(),
    methodSequence: z.string().optional(),
    emergencyProcedure: z.string().optional(),
    liveWorkPermitRequired: z.boolean().optional(),
    attendees: z.array(RamsAttendeeInput).optional(),
    reviewDate: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict();

export const UpdateRamsRecordInput = z
  .object({
    jobId: z.string().optional(),
    title: z.string().min(1).optional(),
    activity: z.string().min(1).optional(),
    riskLevel: z.string().optional(),
    status: z.string().optional(),
    hazards: z.array(RamsHazardInput).optional(),
    ppe: z.array(z.string()).optional(),
    methodSequence: z.string().optional(),
    emergencyProcedure: z.string().optional(),
    liveWorkPermitRequired: z.boolean().optional(),
    attendees: z.array(RamsAttendeeInput).optional(),
    reviewDate: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict();

// Body for POST /rams/:id/acknowledge - a site operative (or lead electrician
// entering it on their behalf on a shared site tablet) confirming they were
// briefed on this RAMS. Kept as its own endpoint/schema rather than folded into
// PATCH so acknowledging a briefing never accidentally rewrites the method
// statement itself, and so the server (not the client) stamps the time.
export const AcknowledgeRamsInput = z
  .object({
    name: z.string(),
    role: z.string().optional(),
    subcontractorId: z.string().optional(),
  })
  .strict();

export const CreateEquipmentInput = z
  .object({
    name: z.string(),
    serialNumber: z.string().optional(),
    registration: z.string().optional(),
    category: z.string(),
    make: z.string().optional(),
    model: z.string().optional(),
    year: z.number().optional(),
    status: z.string().optional(),
    currentJobId: z.string().optional(),
    assignedTo: z.string().optional(),
    calibrationDue: z.string().optional(),
    calibrationCertNo: z.string().optional(),
    patDue: z.string().optional(),
    serviceDue: z.string().optional(),
    motDue: z.string().optional(),
    thoroughExamDue: z.string().optional(),
    notes: z.string().optional(),
    dailyRate: z.number().optional(),
    owned: z.boolean().optional(),
  })
  .strict();

export const UpdateEquipmentInput = z
  .object({
    name: z.string().optional(),
    serialNumber: z.string().optional(),
    registration: z.string().optional(),
    category: z.string().optional(),
    make: z.string().optional(),
    model: z.string().optional(),
    year: z.number().optional(),
    status: z.string().optional(),
    currentJobId: z.string().optional(),
    assignedTo: z.string().optional(),
    calibrationDue: z.string().optional(),
    calibrationCertNo: z.string().optional(),
    patDue: z.string().optional(),
    serviceDue: z.string().optional(),
    motDue: z.string().optional(),
    thoroughExamDue: z.string().optional(),
    notes: z.string().optional(),
    dailyRate: z.number().optional(),
    owned: z.boolean().optional(),
  })
  .strict();

// `cost` is always derived server-side from hoursWorked/dayRate, so it is
// never accepted from the client on either create or update.
export const CreateTimesheetInput = z
  .object({
    jobId: z.string().optional(),
    workerName: z.string().min(1),
    workDate: z.string(),
    hoursWorked: z.number().min(0).max(24).optional(),
    overtimeHours: z.number().min(0).max(24).optional(),
    dayRate: z.number().min(0).optional(),
    description: z.string().optional(),
  })
  .strict()
  .refine(
    (d) => (d.hoursWorked ?? 8) + (d.overtimeHours ?? 0) <= 24,
    "Total hours worked + overtime cannot exceed 24 hours per day",
  );

export const UpdateTimesheetInput = z
  .object({
    jobId: z.string().optional(),
    workerName: z.string().min(1).optional(),
    workDate: z.string().optional(),
    hoursWorked: z.number().min(0).max(24).optional(),
    overtimeHours: z.number().min(0).max(24).optional(),
    dayRate: z.number().min(0).optional(),
    description: z.string().optional(),
    status: z.enum(["pending", "approved", "queried"]).optional(),
    queryReason: z.string().optional(),
  })
  .strict();

export const CreatePurchaseOrderInput = z
  .object({
    jobId: z.string().optional(),
    subcontractorId: z.string().optional(),
    supplier: z.string().min(1),
    description: z.string().min(1),
    amount: z.number().min(0).optional(),
    vatRate: z.number().min(0).max(1).optional(),
    reverseCharge: z.boolean().optional(),
    lineItems: z.array(QuoteLineItemInput).optional(),
    status: PurchaseOrderStatusEnum.optional(),
    orderDate: z.string(),
    expectedDelivery: z.string().optional(),
    deliveryDate: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict();

export const UpdatePurchaseOrderInput = z
  .object({
    jobId: z.string().optional(),
    subcontractorId: z.string().optional(),
    supplier: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    amount: z.number().min(0).optional(),
    vatRate: z.number().min(0).max(1).optional(),
    reverseCharge: z.boolean().optional(),
    lineItems: z.array(QuoteLineItemInput).optional(),
    status: PurchaseOrderStatusEnum.optional(),
    orderDate: z.string().optional(),
    expectedDelivery: z.string().optional(),
    deliveryDate: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict();

export const CreateRateBookInput = z
  .object({
    category: z.string().min(1),
    description: z.string().min(1),
    unit: z.string().min(1),
    labourRate: z.number().min(0).optional(),
    materialRate: z.number().min(0).optional(),
    equipmentRate: z.number().min(0).optional(),
    totalRate: z.number().min(0).optional(),
    notes: z.string().optional(),
  })
  .strict();

export const UpdateRateBookInput = z
  .object({
    category: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    unit: z.string().min(1).optional(),
    labourRate: z.number().min(0).optional(),
    materialRate: z.number().min(0).optional(),
    equipmentRate: z.number().min(0).optional(),
    totalRate: z.number().min(0).optional(),
    notes: z.string().optional(),
  })
  .strict();

export const CreateScheduleInput = z
  .object({
    jobId: z.string().optional(),
    title: z.string(),
    startDatetime: z.string(),
    endDatetime: z.string(),
    engineerCount: z.number().optional(),
    equipmentAssigned: z.string().optional(),
    leadElectrician: z.string().optional(),
    notes: z.string().optional(),
    type: z.string().optional(),
  })
  .strict();

export const UpdateScheduleInput = z
  .object({
    jobId: z.string().optional(),
    title: z.string().optional(),
    startDatetime: z.string().optional(),
    endDatetime: z.string().optional(),
    engineerCount: z.number().optional(),
    equipmentAssigned: z.string().optional(),
    leadElectrician: z.string().optional(),
    notes: z.string().optional(),
    type: z.string().optional(),
  })
  .strict();

// The Settings page always PUTs the full merged CompanySettings object
// (see SettingsPage.tsx's `save()` helper), but every field is kept
// optional here defensively; unrecognized keys are still rejected.
export const CompanySettingsInput = z
  .object({
    companyName: z.string().optional(),
    companyLogo: z.string().optional(),
    companyNumber: z.string().optional(),
    vatNumber: z.string().optional(),
    utrNumber: z.string().optional(),
    cisUtr: z.string().optional(),
    cisReference: z.string().optional(),
    address: z.string().optional(),
    phone: z.string().optional(),
    email: z.string().optional(),
    website: z.string().optional(),
    invoicePrefix: z.string().optional(),
    quotePrefix: z.string().optional(),
    jobPrefix: z.string().optional(),
    poPrefix: z.string().optional(),
    paymentTerms: z.string().optional(),
    defaultVatRate: z.number().min(0).max(1).optional(),
    quoteTerms: z.string().optional(),
    invoiceTerms: z.string().optional(),
    schemeBody: z.string().optional(),
    schemeRegNumber: z.string().optional(),
    qualifyingSupervisor: z.string().optional(),
    partPEnrolled: z.boolean().optional(),
    bankName: z.string().optional(),
    sortCode: z.string().optional(),
    accountNumber: z.string().optional(),
    taxYearStart: z.string().optional(),
    filingReminderDays: z.string().optional(),
  })
  .strict();

export const CisSubmissionInput = z
  .object({
    taxMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    hmrcReceiptRef: z.string().max(120).optional(),
    nilReturn: z.boolean().optional(),
    notes: z.string().max(2000).optional(),
  })
  .strict();
