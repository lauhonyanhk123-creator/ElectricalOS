export type JobStatus =
  | "enquiry"
  | "quoted"
  | "active"
  | "on_hold"
  | "complete"
  | "cancelled";

export type JobType =
  | "rewire"
  | "eicr"
  | "consumer_unit"
  | "ev_charging"
  | "solar_pv"
  | "commercial_fitout"
  | "lighting"
  | "fire_alarm"
  | "emergency_lighting"
  | "testing_inspection"
  | "fault_finding"
  | "maintenance"
  | "data_comms"
  | "switchgear";

export interface Job {
  id: string;
  job_number: string;
  title: string;
  client_id: string | null;
  client?: { company_name: string; address?: string | null } | null;
  type: JobType | null;
  site_address: string | null;
  value: number | null;
  start_date: string | null;
  end_date: string | null;
  status: JobStatus;
  progress_percent: number;
  description: string | null;
  created_at: string;
  lead_electrician: string | null;
  assigned_user_ids?: string[];
  engineer_count: number | null;
  part_p_notifiable: boolean;
  dno_notification_ref: string | null;
  supply_type: string | null;
  certificate_required: string | null;
}

export type CertificateType =
  | "eic"
  | "meiwc"
  | "eicr"
  | "bs5266"
  | "bs5839"
  | "pat";

export type CertificateStatus = "draft" | "issued" | "superseded";
export type CertificateOutcome = "satisfactory" | "unsatisfactory" | "na";
export type ObservationCode = "C1" | "C2" | "C3" | "FI";

export interface CertificateObservation {
  code: ObservationCode;
  item: string;
  location?: string;
  regulation?: string;
  recommendation?: string;
}

export interface DistributionBoard {
  id?: string;
  name: string;
  location?: string;
  supply_phase?: string;
  main_switch_type?: string;
  main_switch_rating_a?: number;
  zdb_ohms?: number;
  ipf_ka?: number;
}

export interface CircuitTestRow {
  id?: string;
  board_name?: string;
  circuit_ref: string;
  description: string;
  wiring_type?: string;
  ref_method?: string;
  live_csa_mm2?: string;
  cpc_csa_mm2?: string;
  ocpd_type?: string;
  ocpd_rating_a?: number;
  max_zs_ohms?: number;
  r1_plus_r2_ohms?: number;
  r1_ohms?: number;
  rn_ohms?: number;
  r2_ohms?: number;
  ir_live_earth_mohm?: string;
  ir_live_live_mohm?: string;
  polarity_ok?: boolean;
  measured_zs_ohms?: number;
  rcd_type?: string;
  rcd_ma?: number;
  rcd_trip_ms?: number;
  afdd_tested?: boolean;
  result?: "pass" | "fail" | "lim" | "na";
}

export interface ComplianceScheduleItem {
  id?: string;
  ref: string;
  location: string;
  item_type?: string;
  test_detail?: string;
  reading?: string;
  status?: "pass" | "fail" | "na";
  notes?: string;
}

export interface Certificate {
  id: string;
  cert_number: string;
  type: CertificateType;
  job_id: string | null;
  job_number: string | null;
  job_title: string | null;
  client_id: string | null;
  client_name: string | null;
  site_address: string | null;
  status: CertificateStatus;
  outcome: CertificateOutcome;
  inspector_name: string | null;
  designer_name?: string | null;
  constructor_name?: string | null;
  qs_name: string | null;
  test_equipment_id: string | null;
  test_equipment_name: string | null;
  test_equipment_serial: string | null;
  inspection_date: string | null;
  next_inspection_date: string | null;
  part_p_notifiable: boolean;
  part_p_notified: boolean;
  part_p_notified_date: string | null;
  part_p_ref: string | null;
  supply_type: string | null;
  earthing_arrangement: string | null;
  ze_value: number | null;
  pfc_value: number | null;
  circuit_count: number | null;
  c1_count: number;
  c2_count: number;
  c3_count: number;
  fi_count: number;
  observations: CertificateObservation[];
  distribution_boards?: DistributionBoard[];
  circuits?: CircuitTestRow[];
  schedules?: ComplianceScheduleItem[];
  extent_and_limitations?: string | null;
  notes: string | null;
  created_at: string;
}

export type QuoteStatus =
  | "draft"
  | "sent"
  | "accepted"
  | "declined"
  | "expired";

export interface LineItem {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  unit_price: number;
  total: number;
}

export interface Quote {
  id: string;
  quote_number: string;
  client_id: string | null;
  client?: { company_name: string; address?: string | null } | null;
  job_id: string | null;
  title: string | null;
  status: QuoteStatus;
  subtotal: number;
  vat_rate?: number;
  reverse_charge?: boolean;
  vat_amount: number;
  total_amount: number;
  valid_until: string | null;
  notes: string | null;
  decline_reason?: string | null;
  line_items: LineItem[];
  created_at: string;
  sent_at: string | null;
}

export type InvoiceStatus = "draft" | "sent" | "paid" | "overdue" | "credited";

export interface Invoice {
  id: string;
  invoice_number: string;
  client_id: string | null;
  client?: { company_name: string; address?: string | null } | null;
  subcontractor_id?: string | null;
  subcontractor_name?: string | null;
  job_id: string | null;
  job?: { title: string } | null;
  quote_id: string | null;
  subtotal: number;
  labour_amount?: number | null;
  materials_amount?: number | null;
  vat_rate?: number;
  reverse_charge?: boolean;
  vat_amount: number;
  total_amount: number;
  line_items?: LineItem[];
  status: InvoiceStatus;
  issued_date: string;
  due_date: string | null;
  paid_at: string | null;
  notes: string | null;
  created_at: string;
  cis_deduction: number | null;
}

export type ClientType =
  | "domestic"
  | "landlord"
  | "letting_agent"
  | "commercial"
  | "main_contractor";

export interface Client {
  id: string;
  company_name: string;
  client_type?: ClientType;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  billing_address?: string | null;
  payment_terms?: string | null;
  cis_end_user?: boolean;
  vat_number: string | null;
  notes: string | null;
  created_at: string;
  total_jobs: number;
  total_value: number;
}

export type CISStatus =
  | "gross"
  | "net"
  | "verified_net"
  | "unmatched"
  | "unverified";

export interface Subcontractor {
  id: string;
  company_name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  utr_number: string | null;
  cis_status: CISStatus;
  cis_deduction_rate: number;
  cis_verification_number?: string | null;
  cis_verified_at?: string | null;
  trade: string | null;
  ecs_card_number: string | null;
  ecs_card_expiry: string | null;
  eighteenth_edition: boolean;
  testing_qual: string | null;
  scheme_membership: string | null;
  scheme_number: string | null;
  public_liability_expiry: string | null;
  address: string | null;
  notes: string | null;
  created_at: string;
  active: boolean;
}

export type DocumentType =
  | "rams"
  | "insurance"
  | "certification"
  | "calibration"
  | "part_p"
  | "compliance"
  | "contract"
  | "other";
export type DocumentStatus = "valid" | "expiring_soon" | "expired" | "pending";
export type DocumentRelatedTo =
  | "company"
  | "job"
  | "subcontractor"
  | "equipment";

export interface Document {
  id: string;
  name: string;
  type: DocumentType;
  status: DocumentStatus;
  expiry_date: string | null;
  issued_date: string | null;
  related_to: DocumentRelatedTo;
  related_id: string | null;
  related_name: string | null;
  notes: string | null;
  file_path: string | null;
  visibility?: "manager" | "assigned_job" | "company";
  created_at: string;
}

export interface ScheduleEntry {
  id: string;
  job_id: string | null;
  job?: {
    job_number: string;
    title: string;
    client: { company_name: string } | null;
  } | null;
  title: string;
  start_datetime: string;
  end_datetime: string;
  engineer_count: number;
  equipment_assigned: string | null;
  lead_electrician: string | null;
  notes: string | null;
  type:
    | "site_work"
    | "testing_commissioning"
    | "delivery"
    | "inspection"
    | "meeting"
    | "other";
}

export type EquipmentStatus =
  | "available"
  | "on_site"
  | "in_calibration"
  | "maintenance"
  | "hired_in"
  | "disposed";

export interface Equipment {
  id: string;
  name: string;
  serial_number: string | null;
  registration: string | null;
  category: string;
  make: string | null;
  model: string | null;
  year: number | null;
  status: EquipmentStatus;
  current_job_id: string | null;
  current_job?: { title: string } | null;
  assigned_to: string | null;
  calibration_due: string | null;
  calibration_cert_no: string | null;
  pat_due: string | null;
  service_due: string | null;
  mot_due: string | null;
  thorough_exam_due: string | null;
  notes: string | null;
  daily_rate: number | null;
  owned: boolean;
}

export type RamsRiskLevel = "low" | "medium" | "high";
export type RamsStatus = "draft" | "active" | "archived";

export interface RamsHazard {
  hazard: string;
  who_at_risk: string | null;
  controls: string | null;
  risk_before: string | null;
  risk_after: string | null;
}

export interface RamsAttendee {
  name: string;
  role: string | null;
  subcontractor_id: string | null;
  acknowledged: boolean;
  acknowledged_at: string | null;
}

export interface RamsRecord {
  id: string;
  job_id: string | null;
  job_title: string | null;
  title: string;
  activity: string;
  risk_level: RamsRiskLevel;
  status: RamsStatus;
  hazards: RamsHazard[];
  ppe: string[];
  method_sequence?: string | null;
  emergency_procedure?: string | null;
  live_work_permit_required?: boolean;
  briefed_at: string | null;
  briefed_by: string | null;
  attendees: RamsAttendee[];
  review_date: string | null;
  notes: string | null;
  created_at: string;
}

export interface RateBookEntry {
  id: string;
  category: string;
  description: string;
  unit: string;
  labour_rate: number;
  material_rate: number;
  equipment_rate: number;
  total_rate: number;
  notes: string | null;
}

export type PurchaseOrderStatus = "draft" | "ordered" | "received" | "invoiced";

export interface PurchaseOrder {
  id: string;
  po_number: string;
  job_id: string | null;
  job_number: string | null;
  job_title: string | null;
  subcontractor_id?: string | null;
  supplier: string;
  description: string;
  amount: number;
  vat_rate?: number;
  reverse_charge?: boolean;
  vat_amount: number;
  total_amount: number;
  line_items?: LineItem[];
  status: PurchaseOrderStatus;
  order_date: string;
  expected_delivery: string | null;
  delivery_date: string | null;
  notes: string | null;
  created_at: string;
}

export type TimesheetStatus = "pending" | "approved" | "queried";

export interface Timesheet {
  id: string;
  job_id: string | null;
  job_number: string | null;
  job_title: string | null;
  user_id?: string | null;
  worker_name: string;
  work_date: string;
  hours_worked: number;
  overtime_hours?: number;
  day_rate: number | null;
  cost: number | null;
  description: string | null;
  status?: TimesheetStatus;
  approved_by?: string | null;
  approved_at?: string | null;
  query_reason?: string | null;
  created_by: string | null;
  created_at: string;
}

export interface CISReturn {
  id: string;
  tax_month: string;
  period_start?: string | null;
  period_end?: string | null;
  subcontractor_id: string;
  subcontractor_name: string;
  utr: string | null;
  cis_verification_number?: string | null;
  materials_cost?: number;
  labour_gross?: number;
  gross_payment: number;
  deduction_rate: number;
  deduction_amount: number;
  net_payment: number;
  submitted: boolean;
  submitted_at: string | null;
  hmrc_receipt_ref?: string | null;
}
