import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requireGymAccess, requireUser } from "@/lib/authz";
import {
  findWeek,
  getFloorPlan,
  getGymSettings,
  listWeeks,
  saveFloorPlan,
  saveGymSettings,
  saveWeek,
} from "@/lib/storage";
import type { GymSettings } from "@/lib/storage";
import { GET as getGyms } from "@/app/api/gyms/route";
import { POST as uploadWeek } from "@/app/api/story1/upload/route";
import { GET as getUploads } from "@/app/api/story1/uploads/route";
import { GET as getResults } from "@/app/api/story1/results/route";
import { POST as saveLimit } from "@/app/api/story1/limit/route";
import { POST as savePlacement } from "@/app/api/story1/placement/route";
import { POST as saveBrokenMachines } from "@/app/api/story1/broken-machines/route";
import { GET as getFloorPlanRoute, POST as uploadFloorPlan } from "@/app/api/story1/floor-plan/route";

vi.mock("@/lib/authz", () => ({
  requireGymAccess: vi.fn(),
  requireUser: vi.fn(),
}));

vi.mock("@/lib/storage", () => ({
  findWeek: vi.fn(),
  getFloorPlan: vi.fn(),
  getGymSettings: vi.fn(),
  listWeeks: vi.fn(),
  saveFloorPlan: vi.fn(),
  saveGymSettings: vi.fn(),
  saveWeek: vi.fn(),
}));

const gymId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const access = {
  supabase: {} as never,
  user: {
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-10T00:00:00.000Z",
  },
  role: "admin" as const,
  gymId,
  gymName: "Gym A",
};

function allowGymAccess(role: "admin" | "member" = "admin") {
  vi.mocked(requireGymAccess).mockResolvedValue({
    access: { ...access, role },
  });
}

function emptySettings(): GymSettings {
  return {
    limits: {},
    brokenMachines: {},
    placements: {},
    hasFloorPlan: false,
    events: [],
  };
}

function request(path: string, method = "GET", body?: BodyInit) {
  return new NextRequest(`http://localhost${path}`, { method, body });
}

function fileForm(gymField = "gymId") {
  const form = new FormData();
  form.set(gymField, gymId);
  form.set("file", new File([""], "weekly.csv", { type: "text/csv" }));
  return form;
}

describe("gym API authorization boundary", () => {
  beforeEach(() => {
    vi.mocked(requireGymAccess).mockResolvedValue({
      response: NextResponse.json({ error: "Sign in to continue." }, { status: 401 }),
    });
    vi.mocked(requireUser).mockResolvedValue({
      response: NextResponse.json({ error: "Sign in to continue." }, { status: 401 }),
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["gym list", () => getGyms()],
    ["weekly upload", () => uploadWeek(request("/api/story1/upload", "POST", fileForm()),)],
    ["upload history", () => getUploads(request(`/api/story1/uploads?gymId=${gymId}`))],
    ["analytics and activity", () => getResults(request(`/api/story1/results?gymId=${gymId}`))],
    ["limit changes", () => saveLimit(request("/api/story1/limit", "POST", JSON.stringify({
      gymId, equipmentName: "Treadmill", limit: 12,
    })))],
    ["machine placement", () => savePlacement(request("/api/story1/placement", "POST", JSON.stringify({
      gymId, equipmentName: "Treadmill", x: 0.5, y: 0.5,
    })))],
    ["broken-machine settings", () => saveBrokenMachines(request("/api/story1/broken-machines", "POST", JSON.stringify({
      gymId, equipmentName: "Treadmill", brokenCount: 0,
    })))],
    ["floor-plan read", () => getFloorPlanRoute(request(`/api/story1/floor-plan?gymId=${gymId}`))],
    ["floor-plan upload", () => uploadFloorPlan(request("/api/story1/floor-plan", "POST", fileForm()))],
  ])("rejects unauthenticated %s requests before touching storage", async (_name, run) => {
    const response = await run();
    expect(response.status).toBe(401);
    expect(findWeek).not.toHaveBeenCalled();
    expect(getFloorPlan).not.toHaveBeenCalled();
    expect(getGymSettings).not.toHaveBeenCalled();
    expect(listWeeks).not.toHaveBeenCalled();
    expect(saveFloorPlan).not.toHaveBeenCalled();
    expect(saveGymSettings).not.toHaveBeenCalled();
    expect(saveWeek).not.toHaveBeenCalled();
  });

  it("returns the same not-found response for a gym outside the user's memberships", async () => {
    vi.mocked(requireGymAccess).mockResolvedValue({
      response: NextResponse.json({ error: "Gym not found." }, { status: 404 }),
    });

    const response = await getResults(request(`/api/story1/results?gymId=${gymId}`));

    expect(response.status).toBe(404);
    expect(listWeeks).not.toHaveBeenCalled();
    expect(getGymSettings).not.toHaveBeenCalled();
  });

  it("saves an authorized CSV upload with its gym scope and actor history", async () => {
    vi.mocked(requireGymAccess).mockResolvedValue({ access });
    vi.mocked(findWeek).mockResolvedValue(null);
    vi.mocked(getGymSettings).mockResolvedValue(emptySettings());
    vi.mocked(saveWeek).mockResolvedValue();
    vi.mocked(saveGymSettings).mockResolvedValue();

    const form = new FormData();
    form.set("gymId", gymId);
    form.set(
      "file",
      new File(
        [
          "week start date,equipment name,number owned,time of day,day type,total people,total minutes\n" +
            "2026-12-07,Treadmill,10,Early morning,Monday,90,1800",
        ],
        "weekly.csv",
        { type: "text/csv" },
      ),
    );
    const response = await uploadWeek(request("/api/story1/upload", "POST", form));

    expect(response.status).toBe(200);
    expect(saveWeek).toHaveBeenCalledWith(
      expect.objectContaining({ gymName: "Gym A", weekStartDate: "2026-12-07" }),
      access,
    );
    expect(saveGymSettings).toHaveBeenCalledWith(
      "Gym A",
      expect.objectContaining({
        events: [expect.objectContaining({ actorId: access.user.id, type: "upload" })],
      }),
      access,
    );
  });

  it("returns authorized analytics and activity through the existing API", async () => {
    allowGymAccess("member");
    const settings = {
      ...emptySettings(),
      limits: { treadmill: 10 },
      events: [{ at: "2026-12-10T12:00:00.000Z", message: "Uploaded weekly data.", actorId: access.user.id }],
    };
    vi.mocked(listWeeks).mockResolvedValue([]);
    vi.mocked(getGymSettings).mockResolvedValue(settings);

    const response = await getResults(request(`/api/story1/results?gymId=${gymId}`));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.limits).toEqual({ treadmill: 10 });
    expect(body.events[0].actorId).toBe(access.user.id);
    expect(listWeeks).toHaveBeenCalledWith("Gym A", expect.objectContaining({ role: "member", gymId }));
  });

  it("allows an authorized administrator to update a limit and records the actor", async () => {
    vi.mocked(requireGymAccess).mockResolvedValue({ access });
    const settings = emptySettings();
    vi.mocked(getGymSettings).mockResolvedValue(settings);
    vi.mocked(saveGymSettings).mockResolvedValue();

    const response = await saveLimit(request("/api/story1/limit", "POST", JSON.stringify({
      gymId, equipmentName: "Treadmill", limit: 9,
    })));

    expect(response.status).toBe(200);
    expect(settings.limits.treadmill).toBe(9);
    expect(settings.events[0]).toMatchObject({ actorId: access.user.id, type: "limit" });
    expect(saveGymSettings).toHaveBeenCalledWith("Gym A", settings, access);
  });

  it("serves an authorized member's private floor plan through the API", async () => {
    allowGymAccess("member");
    vi.mocked(getFloorPlan).mockResolvedValue(Buffer.from("private image bytes"));

    const response = await getFloorPlanRoute(request(`/api/story1/floor-plan?gymId=${gymId}`));

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("private image bytes");
    expect(getFloorPlan).toHaveBeenCalledWith("Gym A", expect.objectContaining({ role: "member", gymId }));
  });
});
