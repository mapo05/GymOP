import sharp from "sharp";
import { NextRequest, NextResponse } from "next/server";
import { requireGymAccess } from "@/lib/authz";
import { getFloorPlan, getGymSettings, saveFloorPlan, saveGymSettings } from "@/lib/storage";
import { uploadLimitReached } from "@/lib/upload-limit";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const gymId = request.nextUrl.searchParams.get("gymId")?.trim() ?? "";
  const authorization = await requireGymAccess(gymId, "read");
  if (authorization.response) return authorization.response;
  const { access } = authorization;
  try {
    const image = await getFloorPlan(access.gymName, access);
    if (!image) return NextResponse.json({ error: "No floor plan has been uploaded yet." }, { status: 404 });
    return new Response(new Uint8Array(image), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Could not read the floor plan.", error);
    return NextResponse.json({ error: "The floor plan could not be loaded. Please try again." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  let gymId = "";
  let file: File | null = null;
  try {
    const form = await request.formData();
    gymId = String(form.get("gymId") ?? "").trim();
    const candidate = form.get("file");
    file = candidate instanceof File ? candidate : null;
  } catch {
    return NextResponse.json({ error: "Choose a PNG or JPG floor-plan image." }, { status: 400 });
  }
  if (!gymId || !file) {
    return NextResponse.json({ error: "Choose a gym and a PNG or JPG floor-plan image." }, { status: 400 });
  }
  if (file.size > 10 * 1024 * 1024) {
    return NextResponse.json({ error: "The image is larger than 10 MB. Choose a smaller image." }, { status: 400 });
  }

  const authorization = await requireGymAccess(gymId, "write");
  if (authorization.response) return authorization.response;
  const { access } = authorization;

  let sanitized: Buffer;
  try {
    const input = Buffer.from(await file.arrayBuffer());
    const metadata = await sharp(input, { limitInputPixels: 40_000_000 }).metadata();
    if (metadata.format !== "png" && metadata.format !== "jpeg") {
      return NextResponse.json({ error: "Choose a PNG or JPG image. Other image types are not accepted." }, { status: 400 });
    }
    sanitized = await sharp(input, { limitInputPixels: 40_000_000 })
      .rotate()
      .png()
      .toBuffer();
    if (sanitized.length > 10 * 1024 * 1024) {
      return NextResponse.json({ error: "The cleaned image is larger than 10 MB. Choose a smaller image." }, { status: 400 });
    }
  } catch {
    return NextResponse.json(
      { error: "This image could not be read. Choose a valid PNG or JPG file and try again." },
      { status: 400 },
    );
  }

  try {
    const settings = await getGymSettings(access.gymName, access);
    if (uploadLimitReached(settings.events)) {
      return NextResponse.json(
        { error: "This gym has reached 10 uploads in the last hour. Please wait and try again." },
        { status: 429 },
      );
    }
    await saveFloorPlan(access.gymName, sanitized, access);
    settings.hasFloorPlan = true;
    settings.events.unshift({
      at: new Date().toISOString(),
      type: "upload",
      actorId: access.user.id,
      message: "Uploaded a floor plan.",
    });
    settings.events = settings.events.slice(0, 200);
    try {
      await saveGymSettings(access.gymName, settings, access);
      return NextResponse.json({ message: "Your floor plan was saved." });
    } catch (settingsError) {
      console.error("The floor-plan image was saved, but its settings record could not be updated.", settingsError);
      return NextResponse.json({
        message: "The floor-plan image was saved.",
        warning: "The image was saved, but the floor-plan status/activity record could not be updated. Refresh to verify it appears.",
      });
    }
  } catch (error) {
    console.error("Could not save the floor plan.", error);
    return NextResponse.json(
      { error: "The floor plan could not be saved. Please try again or check the server storage." },
      { status: 500 },
    );
  }
}
