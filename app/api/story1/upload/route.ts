import { NextRequest, NextResponse } from "next/server";
import { parseUploadedData, type GymUpload, type ParsedUpload } from "@/lib/story1";
import { uploadLimitReached } from "@/lib/upload-limit";
import { requireGymAccess } from "@/lib/authz";
import {
  findWeek,
  getGymSettings,
  saveGymSettings,
  saveWeek,
  type GymSettings,
} from "@/lib/storage";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  if (!form) {
    return NextResponse.json({ error: "Choose an .xlsx or .csv file." }, { status: 400 });
  }
  const gymId = String(form.get("gymId") ?? "").trim();
  const file = form.get("file");
  const replace = form.get("replace") === "true";
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Choose an .xlsx or .csv file." }, { status: 400 });
  }
  if (file.size > 5 * 1024 * 1024) {
    return NextResponse.json({ error: "The file is larger than 5 MB. Choose a smaller file." }, { status: 400 });
  }

  const authorization = await requireGymAccess(gymId, "write");
  if (authorization.response) return authorization.response;
  const { access } = authorization;

  let upload: ParsedUpload;
  try {
    const extension = file.name.toLowerCase().split(".").pop();
    if (extension !== "xlsx" && extension !== "csv") {
      return NextResponse.json({ error: "Choose a file with an .xlsx or .csv name." }, { status: 400 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    upload = await parseUploadedData(bytes, file.name, access.gymName);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The file could not be uploaded.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  let existing: GymUpload | null = null;
  let settings: GymSettings;
  try {
    existing = await findWeek(access.gymName, upload.weekStartDate, access);

    if (existing && !replace) {
      return NextResponse.json(
        { error: "Data already exists for this week. Replace this week's data or cancel." },
        { status: 409 },
      );
    }

    settings = await getGymSettings(access.gymName, access);
    if (uploadLimitReached(settings.events)) {
      return NextResponse.json(
        { error: "This gym has reached 10 uploads in the last hour. Please wait and try again." },
        { status: 429 },
      );
    }

    await saveWeek(upload, access);
  } catch (error) {
    console.error("Could not save an upload.", error);
    return NextResponse.json(
      { error: "The file could not be saved. No success was reported. Please try again or check server storage." },
      { status: 500 },
    );
  }

  try {
    settings.events.unshift({
      at: new Date().toISOString(),
      type: "upload",
      actorId: access.user.id,
      message: `${existing ? "Replaced" : "Uploaded"} ${upload.rowsSaved} rows for the week starting ${upload.weekStartDate}.`,
    });
    settings.events = settings.events.slice(0, 200);
    await saveGymSettings(access.gymName, settings, access);
  } catch (error) {
    console.error("The upload was saved, but its activity record could not be saved.", error);
    return NextResponse.json({
      message: `Saved ${upload.rowsSaved} rows for the week starting ${upload.weekStartDate}.`,
      warning: "The spreadsheet was saved, but the activity log could not be updated.",
      rowsSaved: upload.rowsSaved,
      weekStartDate: upload.weekStartDate,
      warnings: upload.warnings,
    });
  }

  return NextResponse.json(
    {
      message: `Saved ${upload.rowsSaved} row${upload.rowsSaved === 1 ? "" : "s"} for ${access.gymName}.`,
      rowsSaved: upload.rowsSaved,
      weekStartDate: upload.weekStartDate,
      warnings: upload.warnings,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
