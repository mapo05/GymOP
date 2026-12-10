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
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "");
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

  it("does not make unscoped Supabase requests when only the project URL is configured", async () => {
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");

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

  it("does not use local files as a production fallback", async () => {
    vi.stubEnv("NODE_ENV", "production");

    await expect(getGymSettings("Test Gym")).rejects.toThrow(
      "Persistent server storage is not configured",
    );
  });
});
