import { describe, expect, it } from "vitest";
import { roleCanAccess } from "../lib/authz";

describe("gym role permissions", () => {
  it("allows administrators to read and change their gym", () => {
    expect(roleCanAccess("admin", "read")).toBe(true);
    expect(roleCanAccess("admin", "write")).toBe(true);
  });

  it("limits members to read-only access and rejects unknown roles", () => {
    expect(roleCanAccess("member", "read")).toBe(true);
    expect(roleCanAccess("member", "write")).toBe(false);
    expect(roleCanAccess("owner", "read")).toBe(false);
  });
});
