import { afterEach, describe, expect, it, vi } from "vitest";
import { getGymSettings } from "../lib/storage";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Supabase-only persistence", () => {
  it.each([
    ["neither variable", "", ""],
    ["the project URL only", "https://example.supabase.co", ""],
    ["the service key only", "", "test-key"],
  ])("requires both Supabase settings when %s is configured", async (_configuration, url, key) => {
    vi.stubEnv("SUPABASE_URL", url);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", key);

    await expect(getGymSettings("Test Gym")).rejects.toThrow(
      "Supabase storage is required",
    );
  });
});
