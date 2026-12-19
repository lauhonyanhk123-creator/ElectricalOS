import { describe, expect, it } from "vitest";
import {
  toCertificate,
  toClient,
  toDocument,
  toEquipment,
  toInvoice,
  toJob,
  toPurchaseOrder,
  toQuote,
  toRamsRecord,
  toRateBookEntry,
  toScheduleEntry,
  toSubcontractor,
  toTimesheet,
} from "./apiTransforms";

// The API/DB layer speaks camelCase; the frontend's types.ts speaks
// snake_case throughout. apiTransforms.ts is the only bridge between them.
// Every entity's full field mapping is round-tripped here.

describe("toClient", () => {
  it("maps every camelCase field to its snake_case counterpart", () => {
    const result = toClient({
      id: "client-1",
      companyName: "Acme Electrical",
      contactName: "Jane Doe",
      email: "jane@acme.test",
      phone: "01234 567890",
      address: "1 Switchyard Road",
      vatNumber: "GB123456789",
      notes: "Prefers email contact",
      createdAt: "2026-01-01T00:00:00Z",
      totalJobs: 4,
      totalValue: 12000,
    } as any);

    expect(result).toEqual({
      id: "client-1",
      company_name: "Acme Electrical",
      client_type: "commercial",
      contact_name: "Jane Doe",
      email: "jane@acme.test",
      phone: "01234 567890",
      address: "1 Switchyard Road",
      billing_address: null,
      payment_terms: null,
      cis_end_user: false,
      vat_number: "GB123456789",
      notes: "Prefers email contact",
      created_at: "2026-01-01T00:00:00Z",
      total_jobs: 4,
      total_value: 12000,
    });
  });

  it("defaults nullable/optional fields when absent", () => {
    const result = toClient({
      id: "client-2",
      companyName: "Bare Ltd",
      createdAt: "2026-01-02T00:00:00Z",
    } as any);

    expect(result).toEqual({
      id: "client-2",
      company_name: "Bare Ltd",
      client_type: "commercial",
      contact_name: null,
      email: null,
      phone: null,
      address: null,
      billing_address: null,
      payment_terms: null,
      cis_end_user: false,
      vat_number: null,
      notes: null,
      created_at: "2026-01-02T00:00:00Z",
      total_jobs: 0,
      total_value: 0,
    });
  });
});

describe("toJob", () => {
  it("maps every camelCase field to its snake_case counterpart", () => {
    const result = toJob({
      id: "job-1",
      jobNumber: "EL-2026-001",
      title: "3-Phase DB upgrade",
      clientId: "client-1",
      clientName: "Acme Electrical",
      type: "commercial_fitout",
      siteAddress: "1 Switchyard Road",
      value: 5000,
      startDate: "2026-02-01",
      endDate: "2026-02-15",
      status: "active",
      progressPercent: 40,
      description: "Upgrade main panelboard",
      createdAt: "2026-01-01T00:00:00Z",
      leadElectrician: "Ben Mercer",
      engineerCount: 3,
      partPNotifiable: true,
      dnoNotificationRef: "NGED-99",
      supplyType: "three_phase_tn_c_s",
      certificateRequired: "eic",
    } as any);

    expect(result).toEqual({
      id: "job-1",
      job_number: "EL-2026-001",
      title: "3-Phase DB upgrade",
      client_id: "client-1",
      client: { company_name: "Acme Electrical" },
      type: "commercial_fitout",
      site_address: "1 Switchyard Road",
      value: 5000,
      start_date: "2026-02-01",
      end_date: "2026-02-15",
      status: "active",
      progress_percent: 40,
      description: "Upgrade main panelboard",
      created_at: "2026-01-01T00:00:00Z",
      lead_electrician: "Ben Mercer",
      assigned_user_ids: [],
      engineer_count: 3,
      part_p_notifiable: true,
      dno_notification_ref: "NGED-99",
      supply_type: "three_phase_tn_c_s",
      certificate_required: "eic",
    });
  });

  it("defaults nullable fields and omits the client relation when clientName is absent", () => {
    const result = toJob({
      id: "job-2",
      jobNumber: "EL-2026-002",
      title: "Bare job",
      status: "enquiry",
      progressPercent: 0,
      createdAt: "2026-01-02T00:00:00Z",
      partPNotifiable: false,
    } as any);

    expect(result).toEqual({
      id: "job-2",
      job_number: "EL-2026-002",
      title: "Bare job",
      client_id: null,
      client: null,
      type: null,
      site_address: null,
      value: null,
      start_date: null,
      end_date: null,
      status: "enquiry",
      progress_percent: 0,
      description: null,
      created_at: "2026-01-02T00:00:00Z",
      lead_electrician: null,
      assigned_user_ids: [],
      engineer_count: null,
      part_p_notifiable: false,
      dno_notification_ref: null,
      supply_type: null,
      certificate_required: null,
    });
  });
});

describe("toCertificate", () => {
  it("maps BS 7671 certificate fields and observations to snake_case", () => {
    const result = toCertificate({
      id: "cert-1",
      certNumber: "EICR-2026-001",
      type: "eicr",
      jobId: "job-1",
      jobNumber: "EL-2026-001",
      jobTitle: "3-Phase DB upgrade",
      clientId: "client-1",
      clientName: "Acme Electrical",
      siteAddress: "1 Switchyard Road",
      status: "issued",
      outcome: "unsatisfactory",
      inspectorName: "Ben Mercer",
      designerName: "Callum Reid",
      constructorName: "Ben Mercer",
      qsName: "Callum Reid",
      testEquipmentId: "eq-1",
      testEquipmentName: "Megger MFT1741+",
      testEquipmentSerial: "SN-100",
      inspectionDate: "2026-03-01",
      nextInspectionDate: "2031-03-01",
      partPNotifiable: false,
      partPNotified: false,
      supplyType: "Single-phase 230V",
      earthingArrangement: "TN-C-S",
      zeValue: 0.21,
      pfcValue: 1.9,
      circuitCount: 8,
      c1Count: 0,
      c2Count: 1,
      c3Count: 0,
      fiCount: 0,
      observations: [
        {
          code: "C2",
          item: "No RCD on socket circuit",
          location: "DB1",
          regulation: "411.3.3",
          recommendation: "Install RCBO",
        },
      ],
      distributionBoards: [
        {
          id: "db-1",
          name: "DB1",
          location: "Hallway",
          supplyPhase: "Single-phase",
          mainSwitchType: "100A Isolator",
          mainSwitchRatingA: 100,
          zdbOhms: 0.21,
          ipfKa: 1.9,
        },
      ],
      circuits: [
        {
          id: "c-1",
          boardName: "DB1",
          circuitRef: "1",
          description: "Downstairs Sockets",
          wiringType: "A",
          refMethod: "C",
          liveCsaMm2: "2.5",
          cpcCsaMm2: "1.5",
          ocpdType: "B",
          ocpdRatingA: 32,
          maxZsOhms: 1.37,
          r1PlusR2Ohms: 0.42,
          irLiveEarthMohm: ">200",
          irLiveLiveMohm: ">200",
          polarityOk: true,
          measuredZsOhms: 0.63,
          rcdType: "A",
          rcdMa: 30,
          rcdTripMs: 18,
          afddTested: false,
          result: "pass",
        },
      ],
      schedules: [],
      extentAndLimitations: "100% visual, 20% accessories sampled",
      notes: "Issue remedial quote",
      createdAt: "2026-03-01T10:00:00Z",
    } as any);

    expect(result).toEqual({
      id: "cert-1",
      cert_number: "EICR-2026-001",
      type: "eicr",
      job_id: "job-1",
      job_number: "EL-2026-001",
      job_title: "3-Phase DB upgrade",
      client_id: "client-1",
      client_name: "Acme Electrical",
      site_address: "1 Switchyard Road",
      status: "issued",
      outcome: "unsatisfactory",
      inspector_name: "Ben Mercer",
      designer_name: "Callum Reid",
      constructor_name: "Ben Mercer",
      qs_name: "Callum Reid",
      test_equipment_id: "eq-1",
      test_equipment_name: "Megger MFT1741+",
      test_equipment_serial: "SN-100",
      inspection_date: "2026-03-01",
      next_inspection_date: "2031-03-01",
      part_p_notifiable: false,
      part_p_notified: false,
      part_p_notified_date: null,
      part_p_ref: null,
      supply_type: "Single-phase 230V",
      earthing_arrangement: "TN-C-S",
      ze_value: 0.21,
      pfc_value: 1.9,
      circuit_count: 8,
      c1_count: 0,
      c2_count: 1,
      c3_count: 0,
      fi_count: 0,
      observations: [
        {
          code: "C2",
          item: "No RCD on socket circuit",
          location: "DB1",
          regulation: "411.3.3",
          recommendation: "Install RCBO",
        },
      ],
      distribution_boards: [
        {
          id: "db-1",
          name: "DB1",
          location: "Hallway",
          supply_phase: "Single-phase",
          main_switch_type: "100A Isolator",
          main_switch_rating_a: 100,
          zdb_ohms: 0.21,
          ipf_ka: 1.9,
        },
      ],
      circuits: [
        {
          id: "c-1",
          board_name: "DB1",
          circuit_ref: "1",
          description: "Downstairs Sockets",
          wiring_type: "A",
          ref_method: "C",
          live_csa_mm2: "2.5",
          cpc_csa_mm2: "1.5",
          ocpd_type: "B",
          ocpd_rating_a: 32,
          max_zs_ohms: 1.37,
          r1_plus_r2_ohms: 0.42,
          r1_ohms: undefined,
          rn_ohms: undefined,
          r2_ohms: undefined,
          ir_live_earth_mohm: ">200",
          ir_live_live_mohm: ">200",
          polarity_ok: true,
          measured_zs_ohms: 0.63,
          rcd_type: "A",
          rcd_ma: 30,
          rcd_trip_ms: 18,
          afdd_tested: false,
          result: "pass",
        },
      ],
      schedules: [],
      extent_and_limitations: "100% visual, 20% accessories sampled",
      notes: "Issue remedial quote",
      created_at: "2026-03-01T10:00:00Z",
    });
  });
});

describe("toQuote", () => {
  it("maps every camelCase field, including nested line items", () => {
    const result = toQuote({
      id: "quote-1",
      quoteNumber: "QT-2026-001",
      clientId: "client-1",
      clientName: "Acme Electrical",
      jobId: "job-1",
      title: "Consumer unit quote",
      status: "sent",
      subtotal: 1000,
      vatAmount: 200,
      totalAmount: 1200,
      validUntil: "2026-03-01",
      notes: "Valid for 30 days",
      createdAt: "2026-01-01T00:00:00Z",
      sentAt: "2026-01-02T00:00:00Z",
      lineItems: [
        {
          id: "li-1",
          description: "12-way RCBO board",
          quantity: 1,
          unit: "No",
          unitPrice: 500,
          total: 500,
        },
      ],
    } as any);

    expect(result).toEqual({
      id: "quote-1",
      quote_number: "QT-2026-001",
      client_id: "client-1",
      client: { company_name: "Acme Electrical", address: null },
      job_id: "job-1",
      title: "Consumer unit quote",
      status: "sent",
      subtotal: 1000,
      vat_rate: 0.2,
      reverse_charge: false,
      vat_amount: 200,
      total_amount: 1200,
      valid_until: "2026-03-01",
      notes: "Valid for 30 days",
      decline_reason: null,
      created_at: "2026-01-01T00:00:00Z",
      sent_at: "2026-01-02T00:00:00Z",
      line_items: [
        {
          id: "li-1",
          description: "12-way RCBO board",
          quantity: 1,
          unit: "No",
          unit_price: 500,
          total: 500,
        },
      ],
    });
  });

  it("defaults line_items to an empty array when lineItems is absent", () => {
    const result = toQuote({
      id: "quote-2",
      quoteNumber: "QT-2026-002",
      status: "draft",
      subtotal: 0,
      vatAmount: 0,
      totalAmount: 0,
      createdAt: "2026-01-02T00:00:00Z",
    } as any);

    expect(result.line_items).toEqual([]);
    expect(result.client).toBeNull();
  });
});

describe("toInvoice", () => {
  it("maps every camelCase field to its snake_case counterpart", () => {
    const result = toInvoice({
      id: "invoice-1",
      invoiceNumber: "INV-2026-001",
      clientId: "client-1",
      clientName: "Acme Electrical",
      jobId: "job-1",
      jobTitle: "3-Phase DB upgrade",
      quoteId: "quote-1",
      subtotal: 1000,
      vatAmount: 200,
      totalAmount: 1200,
      status: "paid",
      issuedDate: "2026-01-01",
      dueDate: "2026-01-31",
      paidAt: "2026-01-20T00:00:00Z",
      notes: "Paid on time",
      createdAt: "2026-01-01T00:00:00Z",
      cisDeduction: 200,
    } as any);

    expect(result).toEqual({
      id: "invoice-1",
      invoice_number: "INV-2026-001",
      client_id: "client-1",
      client: { company_name: "Acme Electrical", address: null },
      subcontractor_id: null,
      subcontractor_name: null,
      job_id: "job-1",
      job: { title: "3-Phase DB upgrade" },
      quote_id: "quote-1",
      subtotal: 1000,
      labour_amount: null,
      materials_amount: null,
      vat_rate: 0.2,
      reverse_charge: false,
      vat_amount: 200,
      total_amount: 1200,
      line_items: [],
      status: "paid",
      issued_date: "2026-01-01",
      due_date: "2026-01-31",
      paid_at: "2026-01-20T00:00:00Z",
      notes: "Paid on time",
      created_at: "2026-01-01T00:00:00Z",
      cis_deduction: 200,
    });
  });
});

describe("toSubcontractor", () => {
  it("maps every camelCase field to its snake_case counterpart", () => {
    const result = toSubcontractor({
      id: "sub-1",
      companyName: "Sparks & Co Testing Ltd",
      contactName: "Pat Sparks",
      email: "pat@sparksco.test",
      phone: "01234 111222",
      utrNumber: "1234567890",
      cisStatus: "gross",
      cisDeductionRate: 0,
      trade: "Testing & Inspection",
      ecsCardNumber: "ECS-12345",
      ecsCardExpiry: "2027-01-01",
      eighteenthEdition: true,
      testingQual: "C&G 2391-52",
      schemeMembership: "NICEIC",
      schemeNumber: "NIC-999",
      publicLiabilityExpiry: "2027-02-01",
      address: "2 Switchyard Road",
      notes: "Reliable",
      createdAt: "2026-01-01T00:00:00Z",
      active: true,
    } as any);

    expect(result).toEqual({
      id: "sub-1",
      company_name: "Sparks & Co Testing Ltd",
      contact_name: "Pat Sparks",
      email: "pat@sparksco.test",
      phone: "01234 111222",
      utr_number: "1234567890",
      cis_status: "gross",
      cis_deduction_rate: 0,
      cis_verification_number: null,
      cis_verified_at: null,
      trade: "Testing & Inspection",
      ecs_card_number: "ECS-12345",
      ecs_card_expiry: "2027-01-01",
      eighteenth_edition: true,
      testing_qual: "C&G 2391-52",
      scheme_membership: "NICEIC",
      scheme_number: "NIC-999",
      public_liability_expiry: "2027-02-01",
      address: "2 Switchyard Road",
      notes: "Reliable",
      created_at: "2026-01-01T00:00:00Z",
      active: true,
    });
  });
});

describe("toDocument", () => {
  it("maps every camelCase field to its snake_case counterpart", () => {
    const result = toDocument({
      id: "doc-1",
      name: "Public Liability Insurance",
      type: "insurance",
      status: "valid",
      expiryDate: "2027-01-01",
      issuedDate: "2026-01-01",
      relatedTo: "subcontractor",
      relatedId: "sub-1",
      relatedName: "Sparks & Co Testing Ltd",
      notes: "Renewed annually",
      filePath: "/uploads/doc-1.pdf",
      createdAt: "2026-01-01T00:00:00Z",
    } as any);

    expect(result).toEqual({
      id: "doc-1",
      name: "Public Liability Insurance",
      type: "insurance",
      status: "valid",
      expiry_date: "2027-01-01",
      issued_date: "2026-01-01",
      related_to: "subcontractor",
      related_id: "sub-1",
      related_name: "Sparks & Co Testing Ltd",
      notes: "Renewed annually",
      file_path: "/uploads/doc-1.pdf",
      visibility: "manager",
      created_at: "2026-01-01T00:00:00Z",
    });
  });
});

describe("toScheduleEntry", () => {
  it("maps every camelCase field, including the nested job/client relation", () => {
    const result = toScheduleEntry({
      id: "sched-1",
      jobId: "job-1",
      jobNumber: "EL-2026-001",
      jobTitle: "3-Phase DB upgrade",
      clientName: "Acme Electrical",
      title: "Second fix & dead test",
      startDatetime: "2026-02-01T08:00:00Z",
      endDatetime: "2026-02-01T16:00:00Z",
      engineerCount: 3,
      equipmentAssigned: "Megger MFT1741+",
      leadElectrician: "Ben Mercer",
      notes: "Bring proving unit",
      type: "site_work",
    } as any);

    expect(result).toEqual({
      id: "sched-1",
      job_id: "job-1",
      job: {
        job_number: "EL-2026-001",
        title: "3-Phase DB upgrade",
        client: { company_name: "Acme Electrical" },
      },
      title: "Second fix & dead test",
      start_datetime: "2026-02-01T08:00:00Z",
      end_datetime: "2026-02-01T16:00:00Z",
      engineer_count: 3,
      equipment_assigned: "Megger MFT1741+",
      lead_electrician: "Ben Mercer",
      notes: "Bring proving unit",
      type: "site_work",
    });
  });

  it("omits the job relation when jobNumber or jobTitle is missing", () => {
    const result = toScheduleEntry({
      id: "sched-2",
      title: "Unassigned entry",
      startDatetime: "2026-02-02T08:00:00Z",
      endDatetime: "2026-02-02T16:00:00Z",
      engineerCount: 1,
      type: "other",
    } as any);

    expect(result.job).toBeNull();
    expect(result.job_id).toBeNull();
  });
});

describe("toEquipment", () => {
  it("maps every camelCase field to its snake_case counterpart", () => {
    const result = toEquipment({
      id: "eq-1",
      name: "Megger MFT1741+",
      serialNumber: "MEG-1234",
      registration: null,
      category: "mft_tester",
      make: "Megger",
      model: "MFT1741+",
      year: 2024,
      status: "on_site",
      currentJobId: "job-1",
      currentJobTitle: "3-Phase DB upgrade",
      assignedTo: "Ben Mercer",
      calibrationDue: "2026-09-01",
      calibrationCertNo: "UKAS-100",
      patDue: "2026-10-01",
      serviceDue: "2026-06-01",
      motDue: "2026-07-01",
      thoroughExamDue: "2026-08-01",
      notes: "Calibrated annually",
      dailyRate: 28,
      owned: true,
    } as any);

    expect(result).toEqual({
      id: "eq-1",
      name: "Megger MFT1741+",
      serial_number: "MEG-1234",
      registration: null,
      category: "mft_tester",
      make: "Megger",
      model: "MFT1741+",
      year: 2024,
      status: "on_site",
      current_job_id: "job-1",
      current_job: { title: "3-Phase DB upgrade" },
      assigned_to: "Ben Mercer",
      calibration_due: "2026-09-01",
      calibration_cert_no: "UKAS-100",
      pat_due: "2026-10-01",
      service_due: "2026-06-01",
      mot_due: "2026-07-01",
      thorough_exam_due: "2026-08-01",
      notes: "Calibrated annually",
      daily_rate: 28,
      owned: true,
    });
  });
});

describe("toRateBookEntry", () => {
  it("maps every camelCase field to its snake_case counterpart", () => {
    const result = toRateBookEntry({
      id: "rate-1",
      category: "Power & Circuits",
      description: "Double 13A socket outlet",
      unit: "Pt",
      labourRate: 62,
      materialRate: 18,
      equipmentRate: 5,
      totalRate: 85,
      notes: "Standard rate",
    } as any);

    expect(result).toEqual({
      id: "rate-1",
      category: "Power & Circuits",
      description: "Double 13A socket outlet",
      unit: "Pt",
      labour_rate: 62,
      material_rate: 18,
      equipment_rate: 5,
      total_rate: 85,
      notes: "Standard rate",
    });
  });
});

describe("toPurchaseOrder", () => {
  it("maps every camelCase field to its snake_case counterpart", () => {
    const result = toPurchaseOrder({
      id: "po-1",
      poNumber: "PO-2026-001",
      jobId: "job-1",
      jobNumber: "EL-2026-001",
      jobTitle: "3-Phase DB upgrade",
      supplier: "CEF Electrical Wholesalers",
      description: "250A TPN Schneider Board",
      amount: 400,
      vatAmount: 80,
      totalAmount: 480,
      status: "ordered",
      orderDate: "2026-01-01",
      expectedDelivery: "2026-01-10",
      deliveryDate: "2026-01-09",
      notes: "Deliver to site",
      createdAt: "2026-01-01T00:00:00Z",
    });

    expect(result).toEqual({
      id: "po-1",
      po_number: "PO-2026-001",
      job_id: "job-1",
      job_number: "EL-2026-001",
      job_title: "3-Phase DB upgrade",
      subcontractor_id: null,
      supplier: "CEF Electrical Wholesalers",
      description: "250A TPN Schneider Board",
      amount: 400,
      vat_rate: 0.2,
      reverse_charge: false,
      vat_amount: 80,
      total_amount: 480,
      line_items: [],
      status: "ordered",
      order_date: "2026-01-01",
      expected_delivery: "2026-01-10",
      delivery_date: "2026-01-09",
      notes: "Deliver to site",
      created_at: "2026-01-01T00:00:00Z",
    });
  });

  it("defaults nullable fields and coerces amounts when absent", () => {
    const result = toPurchaseOrder({
      id: "po-2",
      poNumber: "PO-2026-002",
      supplier: "Bare Supplier",
      description: "Bare order",
      status: "draft",
      orderDate: "2026-01-02",
      createdAt: "2026-01-02T00:00:00Z",
    });

    expect(result).toEqual({
      id: "po-2",
      po_number: "PO-2026-002",
      job_id: null,
      job_number: null,
      job_title: null,
      subcontractor_id: null,
      supplier: "Bare Supplier",
      description: "Bare order",
      amount: 0,
      vat_rate: 0.2,
      reverse_charge: false,
      vat_amount: 0,
      total_amount: 0,
      line_items: [],
      status: "draft",
      order_date: "2026-01-02",
      expected_delivery: null,
      delivery_date: null,
      notes: null,
      created_at: "2026-01-02T00:00:00Z",
    });
  });
});

describe("toTimesheet", () => {
  it("maps every camelCase field to its snake_case counterpart", () => {
    const result = toTimesheet({
      id: "ts-1",
      jobId: "job-1",
      jobNumber: "EL-2026-001",
      jobTitle: "3-Phase DB upgrade",
      userId: "user-1",
      workerName: "Ben Mercer",
      workDate: "2026-02-01",
      hoursWorked: 9,
      overtimeHours: 1,
      dayRate: 240,
      cost: 270,
      description: "DB first fix & SWA gland termination",
      status: "approved",
      approvedBy: "Manager",
      approvedAt: "2026-02-02T09:00:00Z",
      createdBy: "user-1",
      createdAt: "2026-02-01T18:00:00Z",
    });

    expect(result).toEqual({
      id: "ts-1",
      job_id: "job-1",
      job_number: "EL-2026-001",
      job_title: "3-Phase DB upgrade",
      user_id: "user-1",
      worker_name: "Ben Mercer",
      work_date: "2026-02-01",
      hours_worked: 9,
      overtime_hours: 1,
      day_rate: 240,
      cost: 270,
      description: "DB first fix & SWA gland termination",
      status: "approved",
      approved_by: "Manager",
      approved_at: "2026-02-02T09:00:00Z",
      query_reason: null,
      created_by: "user-1",
      created_at: "2026-02-01T18:00:00Z",
    });
  });

  it("defaults hours_worked to 8 and nullable fields to null when absent", () => {
    const result = toTimesheet({
      id: "ts-2",
      workerName: "Bare Electrician",
      workDate: "2026-02-02",
      createdAt: "2026-02-02T18:00:00Z",
    });

    expect(result).toEqual({
      id: "ts-2",
      job_id: null,
      job_number: null,
      job_title: null,
      user_id: null,
      worker_name: "Bare Electrician",
      work_date: "2026-02-02",
      hours_worked: 8,
      overtime_hours: 0,
      day_rate: null,
      cost: null,
      description: null,
      status: "pending",
      approved_by: null,
      approved_at: null,
      query_reason: null,
      created_by: null,
      created_at: "2026-02-02T18:00:00Z",
    });
  });
});

describe("toRamsRecord", () => {
  it("maps electrical method sequence, emergency procedure, and live work permit flag", () => {
    const result = toRamsRecord({
      id: "rams-1",
      title: "DB Change",
      activity: "Safe isolation & board replacement",
      riskLevel: "high",
      status: "active",
      hazards: [],
      ppe: ["Insulated Gloves"],
      methodSequence: "1. Isolate 2. Prove dead 3. Lock off",
      emergencyProcedure: "First aider on site, defibrillator at reception",
      liveWorkPermitRequired: false,
      attendees: [],
      createdAt: "2026-01-01T00:00:00Z",
    } as any);

    expect(result.method_sequence).toBe("1. Isolate 2. Prove dead 3. Lock off");
    expect(result.emergency_procedure).toBe(
      "First aider on site, defibrillator at reception",
    );
    expect(result.live_work_permit_required).toBe(false);
  });
});
