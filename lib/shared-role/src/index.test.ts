import { describe, expect, it } from "vitest";
import { ROLE_RANK, isRole, resolveRole } from "./index";

describe("isRole", () => {
  it("accepts the three valid role strings", () => {
    expect(isRole("admin")).toBe(true);
    expect(isRole("manager")).toBe(true);
    expect(isRole("electrician")).toBe(true);
  });

  it("rejects anything else", () => {
    expect(isRole(undefined)).toBe(false);
    expect(isRole(null)).toBe(false);
    expect(isRole("")).toBe(false);
    expect(isRole("foreman")).toBe(false);
    expect(isRole("owner")).toBe(false);
    expect(isRole(42)).toBe(false);
  });
});

describe("resolveRole (no-role-defaults-to-electrician)", () => {
  it("passes through a recognized role unchanged", () => {
    expect(resolveRole("admin")).toBe("admin");
    expect(resolveRole("manager")).toBe("manager");
    expect(resolveRole("electrician")).toBe("electrician");
  });

  it("defaults to electrician when no role is set", () => {
    expect(resolveRole(undefined)).toBe("electrician");
    expect(resolveRole(null)).toBe("electrician");
  });

  it("defaults to electrician for any unrecognized value", () => {
    expect(resolveRole("owner")).toBe("electrician");
    expect(resolveRole("foreman")).toBe("electrician");
    expect(resolveRole(123)).toBe("electrician");
    expect(resolveRole({})).toBe("electrician");
  });
});

describe("ROLE_RANK", () => {
  it("orders admin above manager above electrician", () => {
    expect(ROLE_RANK.admin).toBeGreaterThan(ROLE_RANK.manager);
    expect(ROLE_RANK.manager).toBeGreaterThan(ROLE_RANK.electrician);
  });
});
