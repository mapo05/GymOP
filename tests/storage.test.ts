import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getGymSettings, saveGymSettings } from "../lib/storage";

let originalCwd: string;
let testDirectory: string;

beforeEach(async () => {
  originalCwd = process.cwd();
  testDirectory = await mkdtemp(path.join(os.tmpdir(), "gymop-storage-"));
  process.chdir(testDirectory);
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
  vi.stubEnv("VERCEL", "");
});

afterEach(async () => {
  process.chdir(originalCwd);
  await rm(testDirectory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe("storage backends", () => {
  it("persists settings to local files during development when cloud storage is not configured", async () => {
    const settings = {
      limits: { treadmill: 10 },
      brokenMachines: {},
      placements: {},
      hasFloorPlan: false,
      events: [],
    };

    await saveGymSettings("Test Gym", settings);

    await expect(getGymSettings("Test Gym")).resolves.toEqual(settings);
  });

  it("requires both Supabase settings if either is provided", async () => {
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");

    await expect(getGymSettings("Test Gym")).rejects.toThrow(
      "requires both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY",
    );
  });

  it("does not use local files as a production fallback", async () => {
    vi.stubEnv("NODE_ENV", "production");

    await expect(getGymSettings("Test Gym")).rejects.toThrow(
      "Persistent server storage is not configured",
    );
  });
});
