import { env } from "cloudflare:test";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  certificatesTable,
  clientsTable,
  createDb,
  equipmentTable,
  jobAssignmentsTable,
  jobsTable,
  userTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import certificatesRouter from "./certificates";
import type { AppEnv } from "../types";

function buildApp(role: "admin" | "manager" | "electrician" = "admin") {
  const app = new Hono<AppEnv>();
  app.use(async (c, next) => {
    c.set("db", createDb(env.DB));
    c.set("userId", "integration-test-user");
    c.set("_role", role);
    c.set("logger", {
      warn: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    } as never);
    await next();
  });
  app.route("/", certificatesRouter);
  return app;
}

const db = createDb(env.DB);

beforeEach(async () => {
  await db
    .insert(clientsTable)
    .values({ id: "cert-test-client", companyName: "Test Lettings Ltd" })
    .onConflictDoUpdate({
      target: clientsTable.id,
      set: { companyName: "Test Lettings Ltd" },
    });

  await db
    .insert(jobsTable)
    .values({
      id: "cert-test-job",
      jobNumber: "EL-TEST-CERT",
      title: "Cert fixture job",
      clientId: "cert-test-client",
    })
    .onConflictDoUpdate({
      target: jobsTable.id,
      set: { title: "Cert fixture job", clientId: "cert-test-client" },
    });

  await db
    .insert(userTable)
    .values({
      id: "integration-test-user",
      name: "Field Electrician",
      email: "elec-cert@example.com",
      role: "electrician",
      active: true,
      emailVerified: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .onConflictDoNothing();
  await db
    .insert(jobAssignmentsTable)
    .values({
      jobId: "cert-test-job",
      userId: "integration-test-user",
      assignedAt: new Date(),
    })
    .onConflictDoNothing();

  await db
    .insert(equipmentTable)
    .values({
      id: "cert-test-mft",
      name: "Megger MFT1741+",
      serialNumber: "MEG-SN-1001",
      category: "mft_tester",
      status: "available",
      calibrationDue: "2099-12-31",
      owned: true,
    })
    .onConflictDoUpdate({
      target: equipmentTable.id,
      set: {
        name: "Megger MFT1741+",
        serialNumber: "MEG-SN-1001",
        calibrationDue: "2099-12-31",
      },
    });

  await db
    .insert(equipmentTable)
    .values({
      id: "cert-expired-mft",
      name: "Expired MFT",
      serialNumber: "MEG-OLD",
      category: "mft_tester",
      status: "available",
      calibrationDue: "2020-01-01",
      owned: true,
    })
    .onConflictDoUpdate({
      target: equipmentTable.id,
      set: { calibrationDue: "2020-01-01" },
    });
});

describe("/certificates", () => {
  it("creates, edits in draft with circuit schedule, locks issued certs from electrician edits, and allows manager amendment/delete", async () => {
    const app = buildApp("electrician");
    const year = new Date().getFullYear();

    const createRes = await app.request("/certificates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "eicr",
        jobId: "cert-test-job",
        clientId: "cert-test-client",
        siteAddress: "14 High Street, Bristol BS1 4TR",
        status: "draft",
        outcome: "unsatisfactory",
        inspectorName: "Ben Mercer",
        qsName: "Callum Reid",
        testEquipmentId: "cert-test-mft",
        inspectionDate: "2026-04-10",
        nextInspectionDate: "2031-04-10",
        partPNotifiable: true,
        partPNotified: false,
        supplyType: "single_phase",
        earthingArrangement: "TN-C-S",
        zeValue: 0.24,
        pfcValue: 1.8,
        circuitCount: 8,
        distributionBoards: [
          { name: "DB1", location: "Hallway", mainSwitchRatingA: 100 },
        ],
        circuits: [
          {
            boardName: "DB1",
            circuitRef: "1",
            description: "Kitchen Sockets",
            ocpdType: "B",
            ocpdRatingA: 32,
            measuredZsOhms: 0.62,
            result: "pass",
          },
        ],
        observations: [
          {
            code: "C2",
            item: "No RCD protection on socket outlets likely to supply portable outdoor equipment",
            location: "Kitchen ring final",
            regulation: "411.3.3",
          },
          {
            code: "C3",
            item: "Consumer unit enclosure is plastic",
            location: "Hallway cupboard",
            regulation: "421.1.201",
          },
          {
            code: "FI",
            item: "Unable to locate main extraneous gas bond clamp",
            location: "Meter box",
          },
        ],
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as any;
    expect(created.certNumber).toMatch(new RegExp(`^EICR-${year}-\\d+$`));
    expect(created.c1Count).toBe(0);
    expect(created.c2Count).toBe(1);
    expect(created.c3Count).toBe(1);
    expect(created.fiCount).toBe(1);
    expect(created.testEquipmentSerial).toBe("MEG-SN-1001");
    expect(created.testEquipmentName).toBe("Megger MFT1741+");
    expect(created.jobNumber).toBe("EL-TEST-CERT");
    expect(created.clientName).toBe("Test Lettings Ltd");
    expect(created.observations).toHaveLength(3);
    expect(created.circuits).toHaveLength(1);
    expect(created.distributionBoards).toHaveLength(1);

    const getRes = await app.request(`/certificates/${created.id}`);
    expect(getRes.status).toBe(200);
    const fetched = (await getRes.json()) as any;
    expect(fetched.certNumber).toBe(created.certNumber);

    // Electricians cannot formally issue certificates — manager/QS must issue
    const elecIssueRes = await app.request(`/certificates/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "issued",
        outcome: "satisfactory",
        observations: [],
      }),
    });
    expect(elecIssueRes.status).toBe(403);

    // Manager/QS updates draft and formally issues it
    const managerApp = buildApp("manager");
    const issueRes = await managerApp.request(`/certificates/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "issued",
        outcome: "satisfactory",
        observations: [],
      }),
    });
    expect(issueRes.status).toBe(200);
    const issued = (await issueRes.json()) as any;
    expect(issued.status).toBe("issued");
    expect(issued.outcome).toBe("satisfactory");

    // Once issued, electricians cannot tamper with the certificate
    const lockedRes = await app.request(`/certificates/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes: "unauthorized post-issue tamper" }),
    });
    expect(lockedRes.status).toBe(403);

    // Electricians cannot delete certificates; manager role is required.
    const forbiddenDelete = await app.request(`/certificates/${created.id}`, {
      method: "DELETE",
    });
    expect(forbiddenDelete.status).toBe(403);

    // Managers can amend/mark Part P notified, but issued certs cannot be hard-deleted (BS 7671 retention)
    const mgrPatch = await managerApp.request(`/certificates/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        partPNotified: true,
        partPRef: "NAPIT-99102",
      }),
    });
    expect(mgrPatch.status).toBe(200);
    const patched = (await mgrPatch.json()) as any;
    expect(patched.partPNotified).toBe(true);
    expect(patched.partPRef).toBe("NAPIT-99102");

    const blockedDeleteRes = await managerApp.request(
      `/certificates/${created.id}`,
      { method: "DELETE" },
    );
    expect(blockedDeleteRes.status).toBe(409);

    // Mark superseded, then cleanup succeeds
    await managerApp.request(`/certificates/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "superseded" }),
    });
    const deleteRes = await managerApp.request(`/certificates/${created.id}`, {
      method: "DELETE",
    });
    expect(deleteRes.status).toBe(204);

    const remaining = await db
      .select()
      .from(certificatesTable)
      .where(eq(certificatesTable.id, created.id));
    expect(remaining).toHaveLength(0);
  });

  it("blocks issuing a certificate when the test instrument UKAS calibration has expired", async () => {
    const app = buildApp("manager");
    const res = await app.request("/certificates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "eicr",
        status: "issued",
        outcome: "satisfactory",
        testEquipmentId: "cert-expired-mft",
        inspectionDate: "2026-06-01",
      }),
    });
    expect(res.status).toBe(400);
  });
});
