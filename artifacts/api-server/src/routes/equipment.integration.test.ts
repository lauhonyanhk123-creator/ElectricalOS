import { env } from "cloudflare:test";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDb, equipmentTable, jobsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import equipmentRouter from "./equipment";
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
  app.route("/", equipmentRouter);
  return app;
}

const db = createDb(env.DB);

beforeEach(async () => {
  await db
    .insert(jobsTable)
    .values({
      id: "equip-test-job",
      jobNumber: "EL-TEST-EQUIP",
      title: "Equipment fixture job",
    })
    .onConflictDoUpdate({
      target: jobsTable.id,
      set: { title: "Equipment fixture job" },
    });
});

describe("full write cycle for /equipment/:id", () => {
  it("allows electrician read, manager create/update/delete, and enriches currentJobTitle", async () => {
    const electricianApp = buildApp("electrician");
    const managerApp = buildApp("manager");

    const forbiddenCreate = await electricianApp.request("/equipment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Unauthorized MFT",
        category: "mft_tester",
      }),
    });
    expect(forbiddenCreate.status).toBe(403);

    const createRes = await managerApp.request("/equipment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Megger MFT1741+ #04",
        serialNumber: "SN-MFT-04",
        category: "mft_tester",
        make: "Megger",
        model: "MFT1741+",
        assignedTo: "Ben Mercer",
        calibrationDue: "2027-03-01",
        calibrationCertNo: "UKAS-4410",
        status: "on_site",
        currentJobId: "equip-test-job",
        owned: true,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as any;
    expect(created.name).toBe("Megger MFT1741+ #04");
    expect(created.currentJobTitle).toBe("Equipment fixture job");
    expect(created.serialNumber).toBe("SN-MFT-04");

    const listRes = await electricianApp.request("/equipment");
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as any;
    const fetched = list.find((p: any) => p.id === created.id);
    expect(fetched).toBeTruthy();
    expect(fetched.currentJobTitle).toBe("Equipment fixture job");

    const patchRes = await managerApp.request(`/equipment/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "in_calibration" }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as any;
    expect(patched.status).toBe("in_calibration");

    const [persisted] = await db
      .select()
      .from(equipmentTable)
      .where(eq(equipmentTable.id, created.id));
    expect(persisted?.status).toBe("in_calibration");

    const deleteRes = await managerApp.request(`/equipment/${created.id}`, {
      method: "DELETE",
    });
    expect(deleteRes.status).toBe(204);

    const rowsAfterDelete = await db
      .select()
      .from(equipmentTable)
      .where(eq(equipmentTable.id, created.id));
    expect(rowsAfterDelete).toHaveLength(0);
  });
});
