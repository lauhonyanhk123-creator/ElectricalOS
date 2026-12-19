import { Hono } from "hono";
import type { Database } from "@workspace/db";
import {
  certificatesTable,
  clientsTable,
  equipmentTable,
  jobsTable,
} from "@workspace/db";
import { desc, eq, inArray } from "drizzle-orm";
import {
  CreateCertificateInput,
  UpdateCertificateInput,
} from "@workspace/api-zod";
import { getUserRole, requireRole } from "../lib/auth.js";
import { getAssignedJobIds, isAssignedToJob } from "../lib/jobAccess.js";
import { generateId, nextSeqNumber } from "../lib/generateId.js";
import { validateCertificateInstrument } from "../lib/ukCompliance.js";
import { logAudit } from "./audit.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

const CERT_PREFIX: Record<string, string> = {
  eic: "EIC",
  meiwc: "MEIWC",
  eicr: "EICR",
  bs5266: "EML",
  bs5839: "FA",
  pat: "PAT",
};

interface ObservationItem {
  code: "C1" | "C2" | "C3" | "FI";
  item: string;
  location?: string;
  regulation?: string;
  recommendation?: string;
}

function parseJsonArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function parseObservations(raw: string | null | undefined): ObservationItem[] {
  return parseJsonArray<ObservationItem>(raw);
}

function countObservations(observations: ObservationItem[]) {
  let c1Count = 0;
  let c2Count = 0;
  let c3Count = 0;
  let fiCount = 0;
  for (const obs of observations) {
    if (obs.code === "C1") c1Count += 1;
    else if (obs.code === "C2") c2Count += 1;
    else if (obs.code === "C3") c3Count += 1;
    else if (obs.code === "FI") fiCount += 1;
  }
  return { c1Count, c2Count, c3Count, fiCount };
}

async function enrichCertificate(
  db: Database,
  cert: typeof certificatesTable.$inferSelect,
) {
  const [[job], [client], [equip]] = await Promise.all([
    cert.jobId
      ? db
          .select({ jobNumber: jobsTable.jobNumber, title: jobsTable.title })
          .from(jobsTable)
          .where(eq(jobsTable.id, cert.jobId))
      : Promise.resolve([null]),
    cert.clientId
      ? db
          .select({ companyName: clientsTable.companyName })
          .from(clientsTable)
          .where(eq(clientsTable.id, cert.clientId))
      : Promise.resolve([null]),
    cert.testEquipmentId
      ? db
          .select({ name: equipmentTable.name })
          .from(equipmentTable)
          .where(eq(equipmentTable.id, cert.testEquipmentId))
      : Promise.resolve([null]),
  ]);

  return {
    ...cert,
    observations: parseObservations(cert.observations),
    distributionBoards: parseJsonArray(cert.distributionBoards),
    circuits: parseJsonArray(cert.circuits),
    schedules: parseJsonArray(cert.schedules),
    jobNumber: job?.jobNumber ?? null,
    jobTitle: job?.title ?? null,
    clientName: client?.companyName ?? null,
    testEquipmentName: equip?.name ?? null,
  };
}

router.get("/certificates", requireRole("electrician"), async (c) => {
  const db = c.get("db");
  const isFieldOnly = getUserRole(c) === "electrician";
  let rows: (typeof certificatesTable.$inferSelect)[];
  if (isFieldOnly) {
    const assigned = await getAssignedJobIds(db, c.get("userId"));
    if (assigned.size === 0) return c.json([]);
    rows = await db
      .select()
      .from(certificatesTable)
      .where(inArray(certificatesTable.jobId, [...assigned]))
      .orderBy(desc(certificatesTable.createdAt));
  } else {
    rows = await db
      .select()
      .from(certificatesTable)
      .orderBy(desc(certificatesTable.createdAt));
  }

  const [jobs, clients, equip] = await Promise.all([
    db
      .select({
        id: jobsTable.id,
        jobNumber: jobsTable.jobNumber,
        title: jobsTable.title,
      })
      .from(jobsTable),
    db
      .select({ id: clientsTable.id, companyName: clientsTable.companyName })
      .from(clientsTable),
    db
      .select({ id: equipmentTable.id, name: equipmentTable.name })
      .from(equipmentTable),
  ]);

  const jobMap = new Map(jobs.map((j) => [j.id, j]));
  const clientMap = new Map(clients.map((cl) => [cl.id, cl.companyName]));
  const equipMap = new Map(equip.map((eqItem) => [eqItem.id, eqItem.name]));

  return c.json(
    rows.map((cert) => {
      const job = cert.jobId ? jobMap.get(cert.jobId) : undefined;
      return {
        ...cert,
        observations: parseObservations(cert.observations),
        distributionBoards: parseJsonArray(cert.distributionBoards),
        circuits: parseJsonArray(cert.circuits),
        schedules: parseJsonArray(cert.schedules),
        jobNumber: job?.jobNumber ?? null,
        jobTitle: job?.title ?? null,
        clientName: cert.clientId
          ? (clientMap.get(cert.clientId) ?? null)
          : null,
        testEquipmentName: cert.testEquipmentId
          ? (equipMap.get(cert.testEquipmentId) ?? null)
          : null,
      };
    }),
  );
});

router.post("/certificates", requireRole("electrician"), async (c) => {
  const parsed = CreateCertificateInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const role = getUserRole(c);
  const { observations, distributionBoards, circuits, schedules, ...rest } =
    parsed.data;

  if (role === "electrician") {
    if (!(await isAssignedToJob(db, c.get("userId"), rest.jobId))) {
      return c.json(
        { error: "Forbidden: certificate must be linked to an assigned job" },
        403,
      );
    }
    if (rest.status && rest.status !== "draft") {
      return c.json(
        {
          error:
            "Forbidden: electricians may only save draft certificates. A manager or Qualifying Supervisor must issue them.",
        },
        403,
      );
    }
  }

  const obsList = observations ?? [];
  const counts = countObservations(obsList);
  const hasUnsatisfactoryObs =
    counts.c1Count + counts.c2Count + counts.fiCount > 0;
  if (hasUnsatisfactoryObs && rest.outcome === "satisfactory") {
    return c.json(
      {
        error:
          "BS 7671 requires an Unsatisfactory outcome whenever C1, C2, or FI observations are recorded.",
      },
      400,
    );
  }
  if (
    rest.status === "issued" &&
    (rest.type === "eic" || rest.type === "meiwc") &&
    hasUnsatisfactoryObs
  ) {
    return c.json(
      {
        error:
          "New installation work (EIC/MEIWC) cannot be issued with unresolved C1, C2, or FI defects.",
      },
      400,
    );
  }
  if (rest.status === "issued" && !rest.testEquipmentId) {
    return c.json(
      {
        error:
          "A calibrated test instrument must be selected before issuing a certificate.",
      },
      400,
    );
  }
  const effectiveOutcome =
    rest.outcome ?? (hasUnsatisfactoryObs ? "unsatisfactory" : undefined);

  let testEquipmentSerial = rest.testEquipmentSerial;
  if (rest.testEquipmentId) {
    const [equip] = await db
      .select({
        name: equipmentTable.name,
        category: equipmentTable.category,
        status: equipmentTable.status,
        calibrationDue: equipmentTable.calibrationDue,
        serialNumber: equipmentTable.serialNumber,
      })
      .from(equipmentTable)
      .where(eq(equipmentTable.id, rest.testEquipmentId));
    if (!equip) {
      return c.json({ error: "Selected test equipment does not exist" }, 400);
    }
    if (rest.status === "issued") {
      const equipError = validateCertificateInstrument(
        equip,
        rest.inspectionDate,
      );
      if (equipError) {
        return c.json({ error: equipError }, 400);
      }
    }
    if (!testEquipmentSerial && equip.serialNumber) {
      testEquipmentSerial = equip.serialNumber;
    }
  }

  const id = generateId();
  const prefix = CERT_PREFIX[rest.type] ?? "CERT";
  const certNumber = await nextSeqNumber(db, "certificates", prefix);

  const [created] = await db
    .insert(certificatesTable)
    .values({
      id,
      certNumber,
      ...rest,
      ...(effectiveOutcome !== undefined && { outcome: effectiveOutcome }),
      testEquipmentSerial,
      ...counts,
      observations: JSON.stringify(obsList),
      distributionBoards: JSON.stringify(distributionBoards ?? []),
      circuits: JSON.stringify(circuits ?? []),
      schedules: JSON.stringify(schedules ?? []),
    })
    .returning();

  await logAudit(c, "certificate", id, "create", {
    certNumber,
    type: rest.type,
    status: created.status,
  });
  return c.json(await enrichCertificate(db, created), 201);
});

router.get("/certificates/:id", requireRole("electrician"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [cert] = await db
    .select()
    .from(certificatesTable)
    .where(eq(certificatesTable.id, id));
  if (!cert) return c.json({ error: "Not found" }, 404);
  if (
    getUserRole(c) === "electrician" &&
    !(await isAssignedToJob(db, c.get("userId"), cert.jobId))
  ) {
    return c.json({ error: "Forbidden: not assigned to this job" }, 403);
  }
  return c.json(await enrichCertificate(db, cert));
});

router.patch("/certificates/:id", requireRole("electrician"), async (c) => {
  const parsed = UpdateCertificateInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const id = c.req.param("id");
  const { observations, distributionBoards, circuits, schedules, ...rest } =
    parsed.data;

  const [existing] = await db
    .select()
    .from(certificatesTable)
    .where(eq(certificatesTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);

  const role = getUserRole(c);
  if (role === "electrician") {
    if (!(await isAssignedToJob(db, c.get("userId"), existing.jobId))) {
      return c.json({ error: "Forbidden: not assigned to this job" }, 403);
    }
    if (
      rest.jobId !== undefined &&
      rest.jobId !== existing.jobId &&
      !(await isAssignedToJob(db, c.get("userId"), rest.jobId))
    ) {
      return c.json(
        {
          error: "Forbidden: cannot reassign certificate to an unassigned job",
        },
        403,
      );
    }
    if (existing.status === "issued" || existing.status === "superseded") {
      return c.json(
        {
          error:
            "Forbidden: issued certificates are locked and may only be amended or re-opened by a manager or Qualifying Supervisor.",
        },
        403,
      );
    }
    if (rest.status !== undefined && rest.status !== "draft") {
      return c.json(
        {
          error:
            "Forbidden: electricians may only save draft certificates. A manager or Qualifying Supervisor must issue them.",
        },
        403,
      );
    }
  }

  const updateFields: Record<string, unknown> = { ...rest };
  let nextCounts: { c1Count: number; c2Count: number; fiCount: number } | null =
    null;
  if (observations !== undefined) {
    updateFields.observations = JSON.stringify(observations);
    const counts = countObservations(observations);
    Object.assign(updateFields, counts);
    nextCounts = counts;
  }
  if (distributionBoards !== undefined) {
    updateFields.distributionBoards = JSON.stringify(distributionBoards);
  }
  if (circuits !== undefined) {
    updateFields.circuits = JSON.stringify(circuits);
  }
  if (schedules !== undefined) {
    updateFields.schedules = JSON.stringify(schedules);
  }

  const effectiveC1 = nextCounts?.c1Count ?? existing.c1Count;
  const effectiveC2 = nextCounts?.c2Count ?? existing.c2Count;
  const effectiveFi = nextCounts?.fiCount ?? existing.fiCount;
  const effectiveOutcome = rest.outcome ?? existing.outcome;
  const nextStatus = rest.status ?? existing.status;
  const nextType = rest.type ?? existing.type;

  // Enforce BS 7671 Appendix 6: cannot be Satisfactory with open C1/C2/FI codes
  if (
    effectiveC1 + effectiveC2 + effectiveFi > 0 &&
    effectiveOutcome === "satisfactory"
  ) {
    if (rest.outcome === "satisfactory") {
      return c.json(
        {
          error:
            "BS 7671 requires an Unsatisfactory outcome whenever C1, C2, or FI observations are recorded.",
        },
        400,
      );
    }
    updateFields.outcome = "unsatisfactory";
  }

  if (
    nextStatus === "issued" &&
    (nextType === "eic" || nextType === "meiwc") &&
    effectiveC1 + effectiveC2 + effectiveFi > 0
  ) {
    return c.json(
      {
        error:
          "New installation work (EIC/MEIWC) cannot be issued with unresolved C1, C2, or FI defects.",
      },
      400,
    );
  }

  const effectiveEquipId = rest.testEquipmentId ?? existing.testEquipmentId;
  if (nextStatus === "issued" && !effectiveEquipId) {
    return c.json(
      {
        error:
          "A calibrated test instrument must be selected before issuing a certificate.",
      },
      400,
    );
  }
  if (effectiveEquipId && (nextStatus === "issued" || rest.testEquipmentId)) {
    const [equip] = await db
      .select({
        name: equipmentTable.name,
        category: equipmentTable.category,
        status: equipmentTable.status,
        calibrationDue: equipmentTable.calibrationDue,
        serialNumber: equipmentTable.serialNumber,
      })
      .from(equipmentTable)
      .where(eq(equipmentTable.id, effectiveEquipId));
    if (!equip) {
      return c.json({ error: "Selected test equipment does not exist" }, 400);
    }
    if (nextStatus === "issued") {
      const equipError = validateCertificateInstrument(
        equip,
        rest.inspectionDate ?? existing.inspectionDate,
      );
      if (equipError) {
        return c.json({ error: equipError }, 400);
      }
    }
    if (
      rest.testEquipmentId &&
      rest.testEquipmentSerial === undefined &&
      equip.serialNumber
    ) {
      updateFields.testEquipmentSerial = equip.serialNumber;
    }
  }

  const [updated] = await db
    .update(certificatesTable)
    .set(updateFields)
    .where(eq(certificatesTable.id, id))
    .returning();
  if (!updated) return c.json({ error: "Not found" }, 404);

  await logAudit(c, "certificate", id, "update", parsed.data);
  return c.json(await enrichCertificate(db, updated));
});

router.delete("/certificates/:id", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [existing] = await db
    .select({ id: certificatesTable.id, status: certificatesTable.status })
    .from(certificatesTable)
    .where(eq(certificatesTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);
  if (existing.status === "issued") {
    return c.json(
      {
        error:
          "Issued certificates cannot be deleted for BS 7671 statutory retention. Mark the certificate as superseded instead.",
      },
      409,
    );
  }
  await db.delete(certificatesTable).where(eq(certificatesTable.id, id));
  await logAudit(c, "certificate", id, "delete", null);
  return c.body(null, 204);
});

export default router;
