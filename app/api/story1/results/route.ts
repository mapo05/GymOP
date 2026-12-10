import { NextRequest, NextResponse } from "next/server";
import { applyBrokenMachineCounts, buildPastMonthReport, calculateResults } from "@/lib/analytics";
import { normalizeEquipmentName } from "@/lib/story1";
import { requireGymAccess } from "@/lib/authz";
import { getGymSettings, listWeeks } from "@/lib/storage";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const gymId = request.nextUrl.searchParams.get("gymId")?.trim() ?? "";
  const authorization = await requireGymAccess(gymId, "read");
  if (authorization.response) return authorization.response;
  const { access } = authorization;

  try {
    const [storedUploads, settings] = await Promise.all([
      listWeeks(access.gymName, access),
      getGymSettings(access.gymName, access),
    ]);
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
    const latestOwned = new Map<string, number>();
    for (const upload of uploads) {
      for (const row of upload.rows) {
        const key = normalizeEquipmentName(row.equipmentName).toLowerCase();
        if (!latestOwned.has(key)) latestOwned.set(key, row.numberOwned);
      }
    }
    const normalizedBrokenMachines = Object.fromEntries(
      Object.entries(settings.brokenMachines ?? {}).map(([name, count]) => {
        const key = normalizeEquipmentName(name).toLowerCase();
        return [key, Math.min(count, latestOwned.get(key) ?? count)];
      }),
    );
    const results = calculateResults(applyBrokenMachineCounts(rows, normalizedBrokenMachines), {
      weekendView,
      weekCount,
      limits: normalizedLimits,
      today,
    });
    const sortedWeekStarts = [...new Set(uploads.map((upload) => upload.weekStartDate))]
      .sort((a, b) => b.localeCompare(a));
    const latestWeek = sortedWeekStarts[0] ?? null;
    const pastMonthWeeks = latestWeek
      ? Array.from({ length: 4 }, (_, index) => {
          const date = new Date(`${latestWeek}T00:00:00Z`);
          date.setUTCDate(date.getUTCDate() - (3 - index) * 7);
          return date.toISOString().slice(0, 10);
        })
      : [];
    const weeklyResults = Object.fromEntries(
      pastMonthWeeks.map((week) => [
        week,
        calculateResults(
          rows.filter((row) => row.weekStartDate === week),
          { weekendView: "same", weekCount: 1, limits: normalizedLimits, today },
        ),
      ]),
    );
    const pastMonth = buildPastMonthReport(pastMonthWeeks, weeklyResults, normalizedBrokenMachines);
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
        brokenMachines: normalizedBrokenMachines,
        placements: normalizedPlacements,
        pastMonth,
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
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Could not load gym results.", error);
    return NextResponse.json(
      { error: "Results could not be loaded. Please try again or check the server storage." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
