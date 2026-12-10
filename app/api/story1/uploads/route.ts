import { NextRequest, NextResponse } from "next/server";
import { requireGymAccess } from "@/lib/authz";
import { listWeeks } from "@/lib/storage";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const gymId = request.nextUrl.searchParams.get("gymId")?.trim() ?? "";
  const authorization = await requireGymAccess(gymId, "read");
  if (authorization.response) return authorization.response;
  const { access } = authorization;
  try {
    const uploads = await listWeeks(access.gymName, access);
    return NextResponse.json(
      uploads.map((upload) => ({
        gymName: upload.gymName,
        weekStartDate: upload.weekStartDate,
        rowsSaved: upload.rows.length,
        uploadedAt: upload.uploadedAt,
      })),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Could not load saved upload weeks.", error);
    return NextResponse.json(
      { error: "Saved weeks could not be loaded. Please try again or check server storage." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
