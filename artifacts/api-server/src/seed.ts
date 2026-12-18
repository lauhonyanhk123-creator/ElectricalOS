import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { sql } from "drizzle-orm";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  certificatesTable,
  clientsTable,
  documentsTable,
  equipmentTable,
  idCountersTable,
  invoicesTable,
  jobsTable,
  lineItemsTable,
  quotesTable,
  ramsTable,
  rateBookTable,
  scheduleEntriesTable,
  subcontractorsTable,
} from "@workspace/db/schema";

/**
 * Hard safeguard: this script wipes-in fixed demo data and must never touch
 * a real database. It only opens a local Miniflare SQLite file under
 * .wrangler/state, so there is structurally no way to target production.
 */
function assertSafeToSeed() {
  if (process.env.NODE_ENV === "production") {
    console.error(
      "Refusing to seed: NODE_ENV is 'production'. This script inserts fixed " +
        "demo data and must never run in a production environment.",
    );
    process.exit(1);
  }
}

function findLocalD1Database(): string {
  const stateDir = join(
    import.meta.dirname,
    "..",
    ".wrangler",
    "state",
    "v3",
    "d1",
    "miniflare-D1DatabaseObject",
  );

  if (!existsSync(stateDir)) {
    console.error(
      `Refusing to seed: no local D1 state found at ${stateDir}.\n` +
        "Run `pnpm exec wrangler d1 migrations apply electricalos --local` " +
        "from artifacts/api-server first to create it.",
    );
    process.exit(1);
  }

  const sqliteFiles = readdirSync(stateDir).filter((f) =>
    f.endsWith(".sqlite"),
  );

  if (sqliteFiles.length === 0) {
    console.error(
      `Refusing to seed: ${stateDir} exists but contains no .sqlite file.\n` +
        "Run `pnpm exec wrangler d1 migrations apply electricalos --local` " +
        "from artifacts/api-server first.",
    );
    process.exit(1);
  }

  const [newest] = sqliteFiles
    .map((f) => join(stateDir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);

  return newest;
}

assertSafeToSeed();

const dbPath = findLocalD1Database();
console.log(`Seeding local D1 database at ${dbPath}`);
const sqlite = new Database(dbPath);
const db = drizzle(sqlite);

const todayDate = new Date().toISOString().split("T")[0];
function futureDate(offsetDays: number) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().split("T")[0];
}

const year = new Date().getFullYear();

async function seed() {
  console.log("Seeding database...");

  await db
    .insert(clientsTable)
    .values([
      {
        id: "c1",
        companyName: "Midlands Commercial Property Ltd",
        contactName: "Steve Hartley",
        email: "steve@midlandscommercial.co.uk",
        phone: "07712 334 556",
        address: "14 Canalside Business Park, Birmingham, B12 0PQ",
        vatNumber: "GB 234 5678 90",
        notes: "Framework FM client — monthly invoicing on 30-day terms",
      },
      {
        id: "c2",
        companyName: "Trent Developments PLC",
        contactName: "Mark Okafor",
        email: "mark.okafor@trentdev.co.uk",
        phone: "07834 221 890",
        address: "3 Commerce Park, Nottingham, NG1 1AB",
        vatNumber: "GB 876 4321 12",
        notes: "New-build commercial & mixed-use developer",
      },
      {
        id: "c3",
        companyName: "Severn Valley Homes",
        contactName: "Claire Thornton",
        email: "claire@severnvalleyhomes.co.uk",
        phone: "07901 445 123",
        address: "28 Castle Wharf, Worcester, WR1 3DF",
        vatNumber: null,
        notes: "Domestic & PRS portfolio landlord — annual EICR & Part P works",
      },
      {
        id: "c4",
        companyName: "Apex Logistics Midlands",
        contactName: "Gareth Pritchard",
        email: "g.pritchard@apexlogistics.co.uk",
        phone: "0121 496 0820",
        address: "Unit 9, Hub Logistics Park, Coventry, CV7 9QA",
        vatNumber: "GB 512 9087 34",
        notes:
          "24/7 distribution warehouse — out-of-hours shutdowns Sunday 06:00-14:00",
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(jobsTable)
    .values([
      {
        id: "j1",
        jobNumber: `EL-${year}-001`,
        title:
          "Unit 4 Commercial Distribution Board & High-Bay Lighting Fit-Out",
        clientId: "c1",
        type: "commercial_fitout",
        siteAddress: "Unit 4, Canalside Business Park, Birmingham, B12 0PQ",
        value: 38500,
        startDate: futureDate(-12),
        endDate: futureDate(18),
        status: "active",
        progressPercent: 60,
        description:
          "3-phase 250A TPN Schneider Acti9 distribution upgrade, galvanised tray & conduit containment, DALI LED high-bay installation & BS 7671 EIC testing.",
        leadElectrician: "Ben Mercer",
        engineerCount: 3,
        partPNotifiable: false,
        dnoNotificationRef: null,
        supplyType: "three_phase_tn_c_s",
        certificateRequired: "eic",
      },
      {
        id: "j2",
        jobNumber: `EL-${year}-002`,
        title: "Nottingham Fleet EV Charging Hub — 6x 22kW 3-Phase Pedestals",
        clientId: "c2",
        type: "ev_charging",
        siteAddress: "Commerce Park Phase 2, Nottingham, NG1 1AB",
        value: 29400,
        startDate: futureDate(-4),
        endDate: futureDate(22),
        status: "active",
        progressPercent: 35,
        description:
          "SWA submain feeder from LV switchroom, PME O-PEN fault protection, dynamic load management CT clamps, 6x 22kW Rolec EV chargers (BS 7671 Section 722).",
        leadElectrician: "Dan Gallagher",
        engineerCount: 2,
        partPNotifiable: false,
        dnoNotificationRef: "NGED-G99-88421",
        supplyType: "three_phase_tn_c_s",
        certificateRequired: "eic",
      },
      {
        id: "j3",
        jobNumber: `EL-${year}-003`,
        title: "14 Castle Wharf PRS Portfolio 5-Year EICR & Smoke Interlink",
        clientId: "c3",
        type: "eicr",
        siteAddress: "14 Castle Wharf Apartments, Worcester, WR1 3DF",
        value: 3250,
        startDate: futureDate(-20),
        endDate: futureDate(-5),
        status: "complete",
        progressPercent: 100,
        description:
          "Periodic inspection & testing of 10-way split-load installation plus Grade D1 LD2 mains smoke/heat alarm verification.",
        leadElectrician: "Priya Nair",
        engineerCount: 1,
        partPNotifiable: false,
        dnoNotificationRef: null,
        supplyType: "single_phase_tn_c_s",
        certificateRequired: "eicr",
      },
      {
        id: "j4",
        jobNumber: `EL-${year}-004`,
        title: "Oakwood House Full Domestic Rewire & RCBO Consumer Unit",
        clientId: "c3",
        type: "rewire",
        siteAddress: "42 Oakwood Avenue, Worcester, WR3 7LT",
        value: 9850,
        startDate: futureDate(5),
        endDate: futureDate(19),
        status: "quoted",
        progressPercent: 0,
        description:
          "Full first & second fix domestic rewire, 14-way Hager AFDD/Type-A RCBO board with Type 2 SPD, cooker, EV prep, Part P NICEIC Building Control notification.",
        leadElectrician: "Ben Mercer",
        engineerCount: 2,
        partPNotifiable: true,
        dnoNotificationRef: null,
        supplyType: "single_phase_tn_s",
        certificateRequired: "eic",
      },
      {
        id: "j5",
        jobNumber: `EL-${year}-005`,
        title:
          "Apex Hub Emergency Lighting (BS 5266) & Fire Alarm Panel Upgrade",
        clientId: "c4",
        type: "emergency_lighting",
        siteAddress: "Unit 9, Hub Logistics Park, Coventry, CV7 9QA",
        value: 14600,
        startDate: futureDate(-2),
        endDate: futureDate(9),
        status: "active",
        progressPercent: 70,
        description:
          "Replace 38 non-maintained bulkheads with self-test LiFePO4 LED fittings, key test switches, and commission Kentec Syncro AS 2-loop addressable fire panel.",
        leadElectrician: "Dan Gallagher",
        engineerCount: 2,
        partPNotifiable: false,
        dnoNotificationRef: null,
        supplyType: "three_phase_tn_s",
        certificateRequired: "bs5266",
      },
      {
        id: "j6",
        jobNumber: `EL-${year}-006`,
        title: "Commerce Park Roof 48kWp Commercial Solar PV & 40kWh BESS",
        clientId: "c2",
        type: "solar_pv",
        siteAddress: "Plot 3, Commerce Park, Nottingham, NG1 1AB",
        value: 52000,
        startDate: futureDate(14),
        endDate: futureDate(35),
        status: "quoted",
        progressPercent: 0,
        description:
          "DC string wiring, AC/DC surge protection, Fronius Symo inverter bank, G99 export limitation relay & AC isolator interface.",
        leadElectrician: null,
        engineerCount: 3,
        partPNotifiable: false,
        dnoNotificationRef: "NGED-G99-90112",
        supplyType: "three_phase_tn_c_s",
        certificateRequired: "eic",
      },
      {
        id: "j7",
        jobNumber: `EL-${year}-007`,
        title: "22 Severn Close RCBO Consumer Unit Swap & Main Bonding Upgrade",
        clientId: "c3",
        type: "consumer_unit",
        siteAddress: "22 Severn Close, Worcester, WR2 6AA",
        value: 1450,
        startDate: futureDate(3),
        endDate: futureDate(4),
        status: "active",
        progressPercent: 20,
        description:
          "Replace dated plastic Wylex fuseboard with 18th Ed Amendment 2 metalclad RCBO + SPD consumer unit and upgrade gas/water bonding to 10mm2.",
        leadElectrician: "Priya Nair",
        engineerCount: 1,
        partPNotifiable: true,
        dnoNotificationRef: null,
        supplyType: "single_phase_tn_c_s",
        certificateRequired: "eic",
      },
      {
        id: "j8",
        jobNumber: `EL-${year}-008`,
        title: "Apex Mezzanine Cat6A Data Containment & Small Power Extension",
        clientId: "c4",
        type: "data_comms",
        siteAddress: "Unit 9 Mezzanine, Hub Logistics Park, Coventry, CV7 9QA",
        value: 6750,
        startDate: futureDate(25),
        endDate: futureDate(32),
        status: "enquiry",
        progressPercent: 0,
        description:
          "Perimeter dado trunking, twin switched sockets with RCBO circuit additions and 24-port Cat6A patch link to comms cabinet.",
        leadElectrician: null,
        engineerCount: 2,
        partPNotifiable: false,
        dnoNotificationRef: null,
        supplyType: "three_phase_tn_s",
        certificateRequired: "meiwc",
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(subcontractorsTable)
    .values([
      {
        id: "s1",
        companyName: "Mercer Testing & Inspection Ltd",
        contactName: "Ben Mercer",
        email: "ben@mercertesting.co.uk",
        phone: "07791 210 345",
        utrNumber: "4829104726",
        cisStatus: "verified_net",
        cisDeductionRate: 20,
        trade: "Inspection & Testing / EICR",
        ecsCardNumber: "ECS-GB-884120",
        ecsCardExpiry: futureDate(420),
        eighteenthEdition: true,
        testingQual: "C&G 2391-52",
        schemeMembership: "NICEIC",
        schemeNumber: "NIC-049281",
        publicLiabilityExpiry: futureDate(280),
        address: "19 Forge Lane, Bromsgrove, B60 2AU",
        notes: "Qualified Supervisor & BS 7671 lead inspector",
        active: true,
      },
      {
        id: "s2",
        companyName: "Gallagher Fire & Security Systems",
        contactName: "Dan Gallagher",
        email: "dan@gallagherfs.co.uk",
        phone: "07812 990 112",
        utrNumber: "9102837465",
        cisStatus: "gross",
        cisDeductionRate: 0,
        trade: "Fire Alarm (BS 5839) & Emergency Lighting",
        ecsCardNumber: "ECS-GB-552901",
        ecsCardExpiry: futureDate(310),
        eighteenthEdition: true,
        testingQual: "FIA Unit 1-5 & C&G 2391",
        schemeMembership: "NAPIT",
        schemeNumber: "NAP-61842",
        publicLiabilityExpiry: futureDate(195),
        address: "Unit 3, Manor Yard, Coventry, CV4 8TJ",
        notes: "BAFE SP203-1 certified sub-tier contractor",
        active: true,
      },
      {
        id: "s3",
        companyName: "Midlands Solar & EV Integrations",
        contactName: "Callum Reid",
        email: "callum@midlandssolarev.co.uk",
        phone: "07933 614 780",
        utrNumber: "7362910485",
        cisStatus: "verified_net",
        cisDeductionRate: 20,
        trade: "EV Charging & Solar PV / BESS",
        ecsCardNumber: "ECS-GB-773109",
        ecsCardExpiry: futureDate(22),
        eighteenthEdition: true,
        testingQual: "C&G 2919-01 & 2399 Solar PV",
        schemeMembership: "NAPIT",
        schemeNumber: "NAP-77201",
        publicLiabilityExpiry: futureDate(160),
        address: "7 Station Approach, Solihull, B91 3AT",
        notes: "ECS card due for renewal — reminder sent",
        active: true,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(equipmentTable)
    .values([
      {
        id: "eq1",
        name: "Megger MFT1741+ Multifunction Tester",
        serialNumber: "10294857-MFT",
        registration: null,
        category: "mft_tester",
        make: "Megger",
        model: "MFT1741+",
        year: 2024,
        status: "on_site",
        currentJobId: "j1",
        assignedTo: "Ben Mercer",
        calibrationDue: futureDate(190),
        calibrationCertNo: "UKAS-2026-88412",
        patDue: futureDate(240),
        serviceDue: null,
        motDue: null,
        thoroughExamDue: null,
        notes: "Primary 3-phase & Type-B RCD loop/continuity tester",
        dailyRate: 28,
        owned: true,
      },
      {
        id: "eq2",
        name: "Fluke 1664 FC Multifunction Installation Tester",
        serialNumber: "FLK-5591024",
        registration: null,
        category: "mft_tester",
        make: "Fluke",
        model: "1664 FC",
        year: 2023,
        status: "available",
        currentJobId: "j3",
        assignedTo: "Priya Nair",
        calibrationDue: futureDate(12),
        calibrationCertNo: "UKAS-2025-44109",
        patDue: futureDate(180),
        serviceDue: null,
        motDue: null,
        thoroughExamDue: null,
        notes: "Book UKAS calibration check at calibration house this month",
        dailyRate: 25,
        owned: true,
      },
      {
        id: "eq3",
        name: "Seaward Apollo 600+ PAT Analyser",
        serialNumber: "SEA-883210",
        registration: null,
        category: "pat_tester",
        make: "Seaward",
        model: "Apollo 600+",
        year: 2024,
        status: "available",
        currentJobId: null,
        assignedTo: "Priya Nair",
        calibrationDue: futureDate(260),
        calibrationCertNo: "UKAS-2026-30911",
        patDue: futureDate(260),
        serviceDue: null,
        motDue: null,
        thoroughExamDue: null,
        notes: "Includes barcode scanner & 110V adaptor kit",
        dailyRate: 20,
        owned: true,
      },
      {
        id: "eq4",
        name: "FLIR E5 Pro Thermal Imaging Camera",
        serialNumber: "FLIR-6390211",
        registration: null,
        category: "thermal_camera",
        make: "FLIR",
        model: "E5 Pro",
        year: 2024,
        status: "on_site",
        currentJobId: "j5",
        assignedTo: "Dan Gallagher",
        calibrationDue: futureDate(310),
        calibrationCertNo: "CAL-FLIR-9921",
        patDue: futureDate(310),
        serviceDue: null,
        motDue: null,
        thoroughExamDue: null,
        notes: "Used for LV switchboard busbar & termination thermography",
        dailyRate: 35,
        owned: true,
      },
      {
        id: "eq5",
        name: "Ford Transit Custom L2H1 (Van 01)",
        serialNumber: "WF0YXXTTGYPE12094",
        registration: "BV72 ELC",
        category: "fleet_van",
        make: "Ford",
        model: "Transit Custom 300 Limited",
        year: 2022,
        status: "on_site",
        currentJobId: "j1",
        assignedTo: "Ben Mercer",
        calibrationDue: null,
        calibrationCertNo: null,
        patDue: futureDate(140),
        serviceDue: futureDate(65),
        motDue: futureDate(110),
        thoroughExamDue: null,
        notes: "On-board Bott racking + 2kW pure sine inverter",
        dailyRate: 55,
        owned: true,
      },
      {
        id: "eq6",
        name: "Skyjack SJIII 3219 Electric Scissor Lift",
        serialNumber: "SJ3219-44019",
        registration: "MEWP-02",
        category: "access_mewp",
        make: "Skyjack",
        model: "SJIII 3219",
        year: 2021,
        status: "on_site",
        currentJobId: "j5",
        assignedTo: "Dan Gallagher",
        calibrationDue: null,
        calibrationCertNo: null,
        patDue: null,
        serviceDue: futureDate(95),
        motDue: null,
        thoroughExamDue: futureDate(40),
        notes: "6-monthly LOLER thorough examination due next month",
        dailyRate: 75,
        owned: false,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(certificatesTable)
    .values([
      {
        id: "cert1",
        certNumber: `EICR-${year}-001`,
        type: "eicr",
        jobId: "j3",
        clientId: "c3",
        siteAddress: "14 Castle Wharf Apartments, Worcester, WR1 3DF",
        status: "issued",
        outcome: "unsatisfactory",
        inspectorName: "Priya Nair",
        qsName: "Ben Mercer",
        testEquipmentId: "eq2",
        testEquipmentSerial: "FLK-5591024",
        inspectionDate: futureDate(-6),
        nextInspectionDate: futureDate(365 * 5),
        partPNotifiable: false,
        partPNotified: false,
        partPNotifiedDate: null,
        partPRef: null,
        supplyType: "Single-phase 230V 100A",
        earthingArrangement: "TN-C-S",
        zeValue: 0.21,
        pfcValue: 1.95,
        circuitCount: 10,
        c1Count: 0,
        c2Count: 2,
        c3Count: 1,
        fiCount: 0,
        observations: JSON.stringify([
          {
            code: "C2",
            item: "No 30mA RCD protection to ground floor socket circuit likely to supply outdoor portable equipment",
            location: "Distribution Board 1 — Circuit 3",
            regulation: "411.3.3",
            recommendation:
              "Upgrade consumer unit to Type-A 30mA RCBOs with Type 2 SPD",
          },
          {
            code: "C2",
            item: "Absent main protective bonding conductor to incoming metallic gas service",
            location: "External meter cabinet",
            regulation: "411.3.1.2",
            recommendation:
              "Install continuous 10mm2 green/yellow bonding conductor and BS 951 clamp within 600mm of meter outlet",
          },
          {
            code: "C3",
            item: "Existing consumer unit has non-combustible deficiency (insulated plastic enclosure in escape route)",
            location: "Hallway cupboard",
            regulation: "421.1.201",
            recommendation:
              "Upgrade to steel non-combustible enclosure during remedial works",
          },
        ]),
        notes: "Remedial quote required for landlord before tenancy renewal.",
      },
      {
        id: "cert2",
        certNumber: `EIC-${year}-002`,
        type: "eic",
        jobId: "j1",
        clientId: "c1",
        siteAddress: "Unit 4, Canalside Business Park, Birmingham, B12 0PQ",
        status: "draft",
        outcome: "satisfactory",
        inspectorName: "Ben Mercer",
        qsName: "Ben Mercer",
        testEquipmentId: "eq1",
        testEquipmentSerial: "10294857-MFT",
        inspectionDate: todayDate,
        nextInspectionDate: futureDate(365 * 5),
        partPNotifiable: false,
        partPNotified: false,
        partPNotifiedDate: null,
        partPRef: null,
        supplyType: "Three-phase 400/230V 250A",
        earthingArrangement: "TN-C-S",
        zeValue: 0.14,
        pfcValue: 8.4,
        circuitCount: 24,
        c1Count: 0,
        c2Count: 0,
        c3Count: 0,
        fiCount: 0,
        observations: JSON.stringify([]),
        notes:
          "Stage 1 DB schedule complete; final high-bay commissioning tests pending.",
      },
      {
        id: "cert3",
        certNumber: `MEIWC-${year}-003`,
        type: "meiwc",
        jobId: "j7",
        clientId: "c3",
        siteAddress: "22 Severn Close, Worcester, WR2 6AA",
        status: "issued",
        outcome: "satisfactory",
        inspectorName: "Priya Nair",
        qsName: "Ben Mercer",
        testEquipmentId: "eq2",
        testEquipmentSerial: "FLK-5591024",
        inspectionDate: futureDate(-2),
        nextInspectionDate: futureDate(365 * 10),
        partPNotifiable: true,
        partPNotified: false,
        partPNotifiedDate: null,
        partPRef: null,
        supplyType: "Single-phase 230V 80A",
        earthingArrangement: "TN-C-S",
        zeValue: 0.28,
        pfcValue: 1.4,
        circuitCount: 8,
        c1Count: 0,
        c2Count: 0,
        c3Count: 0,
        fiCount: 0,
        observations: JSON.stringify([]),
        notes: "Submit Part P notification via NICEIC portal within 30 days.",
      },
      {
        id: "cert4",
        certNumber: `EML-${year}-004`,
        type: "bs5266",
        jobId: "j5",
        clientId: "c4",
        siteAddress: "Unit 9, Hub Logistics Park, Coventry, CV7 9QA",
        status: "issued",
        outcome: "satisfactory",
        inspectorName: "Dan Gallagher",
        qsName: "Ben Mercer",
        testEquipmentId: "eq4",
        testEquipmentSerial: "FLIR-6390211",
        inspectionDate: futureDate(-1),
        nextInspectionDate: futureDate(365),
        partPNotifiable: false,
        partPNotified: false,
        partPNotifiedDate: null,
        partPRef: null,
        supplyType: "Three-phase 400/230V 400A",
        earthingArrangement: "TN-S",
        zeValue: 0.19,
        pfcValue: 6.2,
        circuitCount: 38,
        c1Count: 0,
        c2Count: 0,
        c3Count: 0,
        fiCount: 0,
        observations: JSON.stringify([]),
        notes:
          "3-hour duration discharge test passed across all 38 emergency bulkheads.",
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(quotesTable)
    .values([
      {
        id: "q1",
        quoteNumber: `QT-${year}-012`,
        clientId: "c1",
        jobId: "j1",
        title: "Unit 4 Three-Phase Submain & LED High-Bay Fit-Out",
        status: "accepted",
        subtotal: 32083.33,
        vatAmount: 6416.67,
        totalAmount: 38500,
        validUntil: futureDate(15),
        notes: "Includes BS 7671 EIC certification & O&M manuals.",
      },
      {
        id: "q2",
        quoteNumber: `QT-${year}-013`,
        clientId: "c3",
        jobId: "j4",
        title: "Oakwood House Full Rewire & 14-Way RCBO/AFDD Board",
        status: "sent",
        subtotal: 8208.33,
        vatAmount: 1641.67,
        totalAmount: 9850,
        validUntil: futureDate(21),
        notes: "Includes Part P Building Regulations compliance certificate.",
      },
      {
        id: "q3",
        quoteNumber: `QT-${year}-011`,
        clientId: "c2",
        jobId: "j6",
        title: "Commerce Park 48kWp Commercial Solar PV & 40kWh BESS",
        status: "sent",
        subtotal: 43333.33,
        vatAmount: 8666.67,
        totalAmount: 52000,
        validUntil: futureDate(30),
        notes: "Subject to NGED G99 export approval.",
      },
      {
        id: "q4",
        quoteNumber: `QT-${year}-009`,
        clientId: "c3",
        jobId: "j3",
        title: "14 Castle Wharf EICR Remedial Package",
        status: "draft",
        subtotal: 1280,
        vatAmount: 256,
        totalAmount: 1536,
        validUntil: futureDate(28),
        notes: "Covers C2/C3 items from EICR-001.",
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(lineItemsTable)
    .values([
      {
        id: "li1",
        quoteId: "q1",
        description: "Schneider Acti9 250A 12-Way TPN Distribution Board & SPD",
        quantity: 2,
        unit: "No",
        unitPrice: 1850,
        total: 3700,
      },
      {
        id: "li2",
        quoteId: "q1",
        description: "Galvanised Heavy-Duty Cable Tray 300mm Supplied & Fixed",
        quantity: 140,
        unit: "m",
        unitPrice: 48,
        total: 6720,
      },
      {
        id: "li3",
        quoteId: "q1",
        description: "150W DALI High-Bay LED Luminaire + Emergency Pack",
        quantity: 32,
        unit: "No",
        unitPrice: 365,
        total: 11680,
      },
      {
        id: "li4",
        quoteId: "q1",
        description: "First/Second Fix Conduit, SWA Submain & BS 7671 Testing",
        quantity: 1,
        unit: "Sum",
        unitPrice: 9983.33,
        total: 9983.33,
      },
      {
        id: "li5",
        quoteId: "q2",
        description: "14-Way Hager Metalclad RCBO + Type 2 SPD Consumer Unit",
        quantity: 1,
        unit: "No",
        unitPrice: 950,
        total: 950,
      },
      {
        id: "li6",
        quoteId: "q2",
        description:
          "Complete 4-Bed Property First & Second Fix Rewire + Part P",
        quantity: 1,
        unit: "Sum",
        unitPrice: 7258.33,
        total: 7258.33,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(invoicesTable)
    .values([
      {
        id: "inv1",
        invoiceNumber: `INV-${year}-021`,
        clientId: "c1",
        jobId: "j1",
        quoteId: "q1",
        subtotal: 15000,
        vatAmount: 3000,
        totalAmount: 18000,
        status: "paid",
        issuedDate: futureDate(-25),
        dueDate: futureDate(5),
        paidAt: new Date(Date.now() - 10 * 86400_000),
        notes: "Stage 1 containment & switchgear delivery payment",
      },
      {
        id: "inv2",
        invoiceNumber: `INV-${year}-025`,
        clientId: "c2",
        jobId: "j2",
        subtotal: 12000,
        vatAmount: 2400,
        totalAmount: 14400,
        status: "sent",
        issuedDate: futureDate(-10),
        dueDate: futureDate(20),
        notes: "EV charger supply & ground civils electrical prep",
      },
      {
        id: "inv3",
        invoiceNumber: `INV-${year}-019`,
        clientId: "c3",
        jobId: "j3",
        subtotal: 3250,
        vatAmount: 650,
        totalAmount: 3900,
        status: "overdue",
        issuedDate: futureDate(-45),
        dueDate: futureDate(-15),
        notes: "EICR inspection completed — awaiting remittance",
      },
      {
        id: "inv4",
        invoiceNumber: `INV-${year}-022`,
        clientId: "c4",
        jobId: "j5",
        subcontractorId: "s2",
        subtotal: 4200,
        vatAmount: 0,
        totalAmount: 4200,
        cisDeduction: 0,
        status: "paid",
        issuedDate: futureDate(-14),
        dueDate: futureDate(16),
        paidAt: new Date(Date.now() - 3 * 86400_000),
        notes: "Subcontractor CIS gross invoice — fire panel commissioning",
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(documentsTable)
    .values([
      {
        id: "d1",
        name: "NICEIC Approved Contractor Enrolment Certificate",
        type: "certification",
        status: "valid",
        issuedDate: futureDate(-180),
        expiryDate: futureDate(185),
        relatedTo: "company",
        relatedName: "ElectricalOS Contractors Ltd",
        notes: "Annual NICEIC assessment passed cleanly",
      },
      {
        id: "d2",
        name: "Public Liability (£10m) & Employers Liability (£10m)",
        type: "insurance",
        status: "valid",
        issuedDate: futureDate(-100),
        expiryDate: futureDate(265),
        relatedTo: "company",
        relatedName: "ElectricalOS Contractors Ltd",
        notes: "Covers commercial, industrial & EV/solar installations",
      },
      {
        id: "d3",
        name: "UKAS Calibration Cert — Fluke 1664 FC (FLK-5591024)",
        type: "calibration",
        status: "expiring_soon",
        issuedDate: futureDate(-353),
        expiryDate: futureDate(12),
        relatedTo: "equipment",
        relatedId: "eq2",
        relatedName: "Fluke 1664 FC Multifunction Installation Tester",
        notes: "Book annual UKAS calibration renewal before next EICR batch",
      },
      {
        id: "d4",
        name: "ECS Gold Card Renewal — Callum Reid",
        type: "certification",
        status: "expiring_soon",
        issuedDate: futureDate(-1073),
        expiryDate: futureDate(22),
        relatedTo: "subcontractor",
        relatedId: "s3",
        relatedName: "Midlands Solar & EV Integrations",
        notes: "ECS H&S assessment booked",
      },
    ])
    .onConflictDoNothing();

  const todayMs = Date.now();
  await db
    .insert(scheduleEntriesTable)
    .values([
      {
        id: "sc1",
        jobId: "j1",
        title: "Unit 4 Second Fix DALI High-Bay Wiring",
        startDatetime: new Date(todayMs + 2 * 3600_000),
        endDatetime: new Date(todayMs + 9 * 3600_000),
        engineerCount: 3,
        equipmentAssigned: "Megger MFT1741+, Transit Van BV72 ELC",
        leadElectrician: "Ben Mercer",
        notes: "Carry GS38 proving unit & lock-off kits for isolator tie-in",
        type: "site_work",
      },
      {
        id: "sc2",
        jobId: "j5",
        title: "Apex Hub Emergency Lighting 3h Test & Fire Loop",
        startDatetime: new Date(todayMs + 26 * 3600_000),
        endDatetime: new Date(todayMs + 34 * 3600_000),
        engineerCount: 2,
        equipmentAssigned: "Skyjack SJIII 3219, FLIR E5 Pro",
        leadElectrician: "Dan Gallagher",
        notes: "IPAF PAL card required on site",
        type: "testing_commissioning",
      },
      {
        id: "sc3",
        jobId: "j7",
        title: "22 Severn Close RCBO Consumer Unit Swap",
        startDatetime: new Date(todayMs + 50 * 3600_000),
        endDatetime: new Date(todayMs + 56 * 3600_000),
        engineerCount: 1,
        equipmentAssigned: "Fluke 1664 FC",
        leadElectrician: "Priya Nair",
        notes: "DNO fuse seal check & Part P photo log before energising",
        type: "site_work",
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(ramsTable)
    .values([
      {
        id: "r1",
        jobId: "j1",
        title: "GS38 Safe Isolation & LV Switchgear Tie-In",
        activity: "3-Phase Distribution Board Installation & Dead/Live Testing",
        riskLevel: "high",
        status: "active",
        hazards: JSON.stringify([
          {
            hazard: "Electric shock / arc flash on 250A 3-phase LV panel",
            whoAtRisk: "Electricians, site FM staff",
            controls:
              "Prove dead using GS38 approved voltage indicator + proving unit (prove-test-prove); apply personal padlock + warning tag; wear arc-rated PPE.",
            riskBefore: "high",
            riskAfter: "low",
          },
          {
            hazard: "Work at height installing 6m high-bay containment",
            whoAtRisk: "Installers, warehouse operatives below",
            controls:
              "IPAF-certified scissor lift on level slab, exclusion barrier tape below work zone, tool lanyards.",
            riskBefore: "medium",
            riskAfter: "low",
          },
        ]),
        ppe: JSON.stringify([
          "Insulated 1000V VDE Gloves",
          "Arc-Rated Visor & FR Coveralls",
          "Dielectric Safety Boots",
          "Hard Hat",
          "Hi-Vis Vest",
          "Safety Glasses",
        ]),
        briefedBy: "Ben Mercer",
        briefedAt: new Date(todayMs - 86400_000),
        attendees: JSON.stringify([
          {
            name: "Ben Mercer",
            role: "Lead Electrician",
            acknowledged: true,
            acknowledgedAt: new Date(todayMs - 86400_000).toISOString(),
          },
        ]),
        reviewDate: futureDate(60),
        notes: "Signed permit-to-work held at main LV switchroom door.",
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(rateBookTable)
    .values([
      {
        id: "rb1",
        category: "Consumer Units & Switchgear",
        description:
          "Supply & fit 12-way Amendment 2 RCBO + SPD metal consumer unit (inc. EIC)",
        unit: "No",
        labourRate: 380,
        materialRate: 295,
        equipmentRate: 25,
        totalRate: 700,
        notes: "Includes Part P notification",
      },
      {
        id: "rb2",
        category: "Testing & Certification",
        description:
          "EICR periodic inspection & test — base 8 circuits + report",
        unit: "No",
        labourRate: 185,
        materialRate: 0,
        equipmentRate: 25,
        totalRate: 210,
        notes: "Per property up to 8 circuits; £18 per additional circuit",
      },
      {
        id: "rb3",
        category: "EV Charging",
        description:
          "Supply & install 7.4kW smart EV charger + O-PEN protection (up to 15m run)",
        unit: "No",
        labourRate: 340,
        materialRate: 585,
        equipmentRate: 25,
        totalRate: 950,
        notes: "Includes BS 7671 Section 722 EIC & DNO notification",
      },
      {
        id: "rb4",
        category: "Power & Circuits",
        description:
          "Double 13A switched socket outlet — 1st & 2nd fix Twin & Earth",
        unit: "Pt",
        labourRate: 62,
        materialRate: 18,
        equipmentRate: 5,
        totalRate: 85,
        notes: "Standard white moulded; brushed steel +£14/pt",
      },
      {
        id: "rb5",
        category: "Containment",
        description:
          "Galvanised cable tray 150mm medium duty — supplied & fixed at <=4m",
        unit: "m",
        labourRate: 24,
        materialRate: 16,
        equipmentRate: 8,
        totalRate: 48,
        notes: "Includes couplers, brackets & earthing fly leads",
      },
      {
        id: "rb6",
        category: "Fire & Emergency Lighting",
        description:
          "3-hour self-test LED emergency bulkhead supplied, wired & certified (BS 5266)",
        unit: "No",
        labourRate: 75,
        materialRate: 58,
        equipmentRate: 12,
        totalRate: 145,
        notes: "Excludes access tower above 4m",
      },
    ])
    .onConflictDoNothing();

  async function syncSeqCounter(
    tableName: string,
    numbers: Array<string | null>,
  ) {
    const highestByYear = new Map<string, number>();
    for (const num of numbers) {
      const match = num?.match(/-(\d{4})-(\d+)$/);
      if (!match) continue;
      const [, y, seq] = match;
      const key = `${tableName}:${y}`;
      highestByYear.set(
        key,
        Math.max(highestByYear.get(key) ?? 0, Number(seq)),
      );
    }
    for (const [key, value] of highestByYear) {
      await db
        .insert(idCountersTable)
        .values({ key, value })
        .onConflictDoUpdate({
          target: idCountersTable.key,
          set: { value: sql`max(${idCountersTable.value}, ${value})` },
        });
    }
  }

  await syncSeqCounter("jobs", [
    `EL-${year}-001`,
    `EL-${year}-002`,
    `EL-${year}-003`,
    `EL-${year}-004`,
    `EL-${year}-005`,
    `EL-${year}-006`,
    `EL-${year}-007`,
    `EL-${year}-008`,
  ]);
  await syncSeqCounter("certificates", [
    `EICR-${year}-001`,
    `EIC-${year}-002`,
    `MEIWC-${year}-003`,
    `EML-${year}-004`,
  ]);
  await syncSeqCounter("quotes", [
    `QT-${year}-012`,
    `QT-${year}-013`,
    `QT-${year}-011`,
    `QT-${year}-009`,
  ]);
  await syncSeqCounter("invoices", [
    `INV-${year}-021`,
    `INV-${year}-025`,
    `INV-${year}-019`,
    `INV-${year}-022`,
  ]);

  console.log("Seed complete.");
}

seed()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(() => {
    sqlite.close();
    process.exit(process.exitCode ?? 0);
  });
