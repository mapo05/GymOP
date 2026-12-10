import { NextRequest, NextResponse } from "next/server";
import { normalizeEquipmentName } from "@/lib/story1";
import { requireGymAccess } from "@/lib/authz";
import { getGymSettings, listWeeks, saveGymSettings } from "@/lib/storage";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Enter a gym, machine, and broken-machine count." }, { status: 400 });
  }

  const input = body as Record<string, unknown>;
  const gymId = typeof input.gymId === "string" ? input.gymId.trim() : "";
  const equipmentName = typeof input.equipmentName === "string" ? input.equipmentName.trim() : "";
  const brokenCount = input.brokenCount;
  if (
    !gymId ||
    !equipmentName ||
    typeof brokenCount !== "number" ||
    !Number.isInteger(brokenCount) ||
    brokenCount < 0
  ) {
    return NextResponse.json({ error: "Enter a non-negative whole-number broken-machine count." }, { status: 400 });
  }

  const authorization = await requireGymAccess(gymId, "write");
  if (authorization.response) return authorization.response;
  const { access } = authorization;
  try {
    const equipmentKey = normalizeEquipmentName(equipmentName).toLowerCase();
    const uploads = await listWeeks(access.gymName, access);
    const latestMatchingRow = uploads
      .flatMap((upload) => upload.rows)
      .find((row) => normalizeEquipmentName(row.equipmentName).toLowerCase() === equipmentKey);

    if (!latestMatchingRow) {
      return NextResponse.json({ error: "No uploaded machine count was found for this equipment." }, { status: 404 });
    }
    if (brokenCount > latestMatchingRow.numberOwned) {
      return NextResponse.json(
        { error: `Broken machines cannot exceed the ${latestMatchingRow.numberOwned} owned units.` },
        { status: 400 },
      );
    }

    const settings = await getGymSettings(access.gymName, access);
    settings.brokenMachines[equipmentKey] = brokenCount;
    settings.events.unshift({
      at: new Date().toISOString(),
      type: "broken-machines",
      actorId: access.user.id,
      message: `Set broken ${equipmentName} units to ${brokenCount} of ${latestMatchingRow.numberOwned}.`,
    });
    settings.events = settings.events.slice(0, 200);
    await saveGymSettings(access.gymName, settings, access);
    return NextResponse.json({ message: `Saved ${brokenCount} broken ${equipmentName} unit${brokenCount === 1 ? "" : "s"}.` });
  } catch (error) {
    console.error("Could not save the broken-machine count.", error);
    return NextResponse.json(
      { error: "The broken-machine count could not be saved. Please try again or check server storage." },
      { status: 500 },
    );
  }
}
