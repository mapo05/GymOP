import { NextRequest, NextResponse } from "next/server";
import { calculateResults } from "@/lib/analytics";
import { normalizeEquipmentName } from "@/lib/story1";
import { getGymSettings, listWeeks, normalizeGymName } from "@/lib/storage";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const gymName = request.nextUrl.searchParams.get("gymName")?.trim();
  if (!gymName) {
    return NextResponse.json({ error: "Enter your gym name to view results." }, { status: 400 });
  }

  try {
    const gym = normalizeGymName(gymName);
    const [storedUploads, settings] = await Promise.all([listWeeks(gym), getGymSettings(gym)]);
    const today = new Date().toISOString().slice(0, 10);
    // Exclude future-dated legacy uploads from the entire results response,
    // including its week selector and missing-week calculations.
    const futureUploads = storedUploads.filter((upload) => upload.weekStartDate > today);
    const uploads = storedUploads.filter((upload) => upload.weekStartDate <= today);
    const rows = uploads.flatMap((upload) => upload.rows);
    const requestedWeekCount = Number(request.nextUrl.searchParams.get("weekCount") ?? "1");
    const weekCount = [1, 4, 12].includes(requestedWeekCount) ? requestedWeekCount : 1;
    const weekendView = request.nextUrl.searchParams.get("weekendView") === "separate"
      ? "separate"
      : "same";
    // Normalize older saved settings so alias/case changes don't orphan limits
    // or floor-plan markers created before this cleanup.
    const normalizedLimits = Object.fromEntries(
      Object.entries(settings.limits).map(([name, value]) => [normalizeEquipmentName(name).toLowerCase(), value]),
    );
    const normalizedPlacements = Object.fromEntries(
      Object.entries(settings.placements).map(([name, value]) => [normalizeEquipmentName(name).toLowerCase(), value]),
    );
    const results = calculateResults(rows, {
      weekendView,
      weekCount,
      limits: normalizedLimits,
      today,
    });
    const sortedWeekStarts = [...new Set(uploads.map((upload) => upload.weekStartDate))]
      .sort((a, b) => b.localeCompare(a));
    const latestWeek = sortedWeekStarts[0] ?? null;
    const expectedWeekStarts: string[] = [];
    if (latestWeek) {
      const cursor = new Date(`${latestWeek}T00:00:00Z`);
      for (let index = 0; index < weekCount; index += 1) {
        const expected = new Date(cursor);
        expected.setUTCDate(expected.getUTCDate() - index * 7);
        expectedWeekStarts.push(expected.toISOString().slice(0, 10));
      }
    }
    const selectedWeekStarts = sortedWeekStarts.filter((week) => expectedWeekStarts.includes(week));
    const missingWeekStarts = expectedWeekStarts.filter((week) => !selectedWeekStarts.includes(week));
    const dataWarnings = [
      ...futureUploads.map((upload) => `${upload.weekStartDate}: future-dated stored upload excluded from results.`),
      ...uploads
        .filter((upload) => selectedWeekStarts.includes(upload.weekStartDate))
        .flatMap((upload) => (upload.warnings ?? []).map((warning) => `${upload.weekStartDate}: ${warning}`)),
    ];

    return NextResponse.json(
      {
        results,
        limits: normalizedLimits,
        placements: normalizedPlacements,
        hasFloorPlan: settings.hasFloorPlan,
        events: settings.events,
        weekStarts: sortedWeekStarts,
        selectedWeekStarts,
        expectedWeekStarts,
        missingWeekStarts,
        dataWarnings,
        weekCount,
        weekendView,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Could not load gym results.", error);
    return NextResponse.json(
      { error: "Results could not be loaded. Please try again or check the server storage." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
