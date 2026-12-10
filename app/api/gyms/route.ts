import { NextResponse } from "next/server";
import { requireUser } from "@/lib/authz";

export async function GET() {
  const auth = await requireUser();
  if (auth.response) return auth.response;

  const { data: memberships, error: membershipError } = await auth.supabase
    .from("gym_memberships")
    .select("gym_id, role")
    .eq("user_id", auth.user.id);
  if (membershipError) {
    console.error("Gym memberships could not be loaded.", membershipError.code);
    return NextResponse.json({ error: "Your gyms could not be loaded." }, { status: 503 });
  }

  if (!memberships?.length) {
    return NextResponse.json(
      { user: { id: auth.user.id, email: auth.user.email }, gyms: [] },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const { data: gyms, error: gymsError } = await auth.supabase
    .from("gyms")
    .select("id, display_name")
    .in("id", memberships.map((membership) => membership.gym_id));
  if (gymsError) {
    console.error("Authorized gyms could not be loaded.", gymsError.code);
    return NextResponse.json({ error: "Your gyms could not be loaded." }, { status: 503 });
  }

  const roleByGym = new Map(memberships.map((membership) => [membership.gym_id, membership.role]));
  return NextResponse.json(
    {
      user: { id: auth.user.id, email: auth.user.email },
      gyms: (gyms ?? []).map((gym) => ({ ...gym, role: roleByGym.get(gym.id) })),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
