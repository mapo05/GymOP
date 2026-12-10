import type { SupabaseClient, User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "./supabase/server";

export type GymRole = "admin" | "member";
export type GymAccess = {
  supabase: SupabaseClient;
  user: User;
  role: GymRole;
  gymId: string;
  gymName: string;
};

export type AuthorizationResult =
  | { access: GymAccess; response?: never }
  | { access?: never; response: NextResponse };

export function roleCanAccess(role: string, operation: "read" | "write") {
  return role === "admin" || (role === "member" && operation === "read");
}

export async function requireUser(): Promise<
  | { supabase: SupabaseClient; user: User; response?: never }
  | { supabase?: never; user?: never; response: NextResponse }
> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      return {
        response: NextResponse.json({ error: "Sign in to continue." }, { status: 401 }),
      };
    }
    return { supabase, user: data.user };
  } catch (error) {
    console.error("Authentication is unavailable.", error instanceof Error ? error.name : "Unknown error");
    return {
      response: NextResponse.json(
        { error: "Sign-in is temporarily unavailable. Check the application configuration." },
        { status: 503 },
      ),
    };
  }
}

export async function requireGymAccess(
  gymId: string,
  operation: "read" | "write",
): Promise<AuthorizationResult> {
  const auth = await requireUser();
  if (auth.response) return { response: auth.response };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(gymId)) {
    return { response: NextResponse.json({ error: "Gym not found." }, { status: 404 }) };
  }

  const { data: membership, error: membershipError } = await auth.supabase
    .from("gym_memberships")
    .select("role")
    .eq("gym_id", gymId)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (membershipError) {
    console.error("Gym access could not be checked.", membershipError.code);
    return {
      response: NextResponse.json({ error: "Gym access could not be checked." }, { status: 503 }),
    };
  }
  if (!membership || !roleCanAccess(membership.role, operation)) {
    return { response: NextResponse.json({ error: "Gym not found." }, { status: 404 }) };
  }

  const { data: gym, error: gymError } = await auth.supabase
    .from("gyms")
    .select("display_name")
    .eq("id", gymId)
    .maybeSingle();
  if (gymError) {
    console.error("Gym access could not be checked.", gymError.code);
    return {
      response: NextResponse.json({ error: "Gym access could not be checked." }, { status: 503 }),
    };
  }
  if (!gym) return { response: NextResponse.json({ error: "Gym not found." }, { status: 404 }) };

  return {
    access: {
      supabase: auth.supabase,
      user: auth.user,
      role: membership.role as GymRole,
      gymId,
      gymName: gym.display_name,
    },
  };
}
