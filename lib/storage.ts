import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { del, get, list, put } from "@vercel/blob";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { GymUpload } from "./story1";

export type StorageContext = {
  supabase: SupabaseClient;
  gymId: string;
  role: "admin" | "member";
};

export type GymSettings = {
  limits: Record<string, number>;
  brokenMachines: Record<string, number>;
  placements: Record<string, { x: number; y: number }>;
  hasFloorPlan: boolean;
  events: { at: string; message: string; type?: string; actorId?: string }[];
};

const emptySettings = (): GymSettings => ({
  limits: {},
  brokenMachines: {},
  placements: {},
  hasFloorPlan: false,
  events: [],
});

type SupabaseWeek = { week_start_date: string; upload: GymUpload };
type SupabaseSettings = { settings: GymSettings };

export function normalizeGymName(name: string) {
  return name.trim().toLowerCase();
}

function safeGymName(name: string) {
  return Buffer.from(normalizeGymName(name), "utf8").toString("base64url") || "unnamed";
}

function useBlobStorage() {
  if (process.env.BLOB_READ_WRITE_TOKEN) return true;
  if (process.env.VERCEL || process.env.NODE_ENV === "production") {
    throw new Error(
      "Persistent server storage is not configured. Set up authenticated Supabase storage or Vercel Blob.",
    );
  }
  return false;
}

async function supabaseFindWeek(context: StorageContext, week: string) {
  const { data, error } = await context.supabase
    .from("weekly_uploads")
    .select("week_start_date, upload")
    .eq("gym_id", context.gymId)
    .eq("week_start_date", week)
    .maybeSingle();
  if (error) throw error;
  return (data as SupabaseWeek | null)?.upload ?? null;
}

async function supabaseSaveWeek(context: StorageContext, upload: GymUpload) {
  const { error } = await context.supabase.from("weekly_uploads").upsert(
    {
      gym_id: context.gymId,
      week_start_date: upload.weekStartDate,
      upload,
      uploaded_at: upload.uploadedAt,
    },
    { onConflict: "gym_id,week_start_date" },
  );
  if (error) throw error;
}

async function supabaseListWeeks(context: StorageContext): Promise<GymUpload[]> {
  const { data, error } = await context.supabase
    .from("weekly_uploads")
    .select("week_start_date, upload")
    .eq("gym_id", context.gymId);
  if (error) throw error;
  const rows = (data ?? []) as SupabaseWeek[];
  const expired = rows.filter((row) => olderThanFiveYears(row.week_start_date));
  if (expired.length && context.role === "admin") {
    const { error: deleteError } = await context.supabase
      .from("weekly_uploads")
      .delete()
      .eq("gym_id", context.gymId)
      .in("week_start_date", expired.map((row) => row.week_start_date));
    if (deleteError) throw deleteError;
  }
  return rows
    .filter((row) => !olderThanFiveYears(row.week_start_date))
    .map((row) => row.upload)
    .sort((a, b) => b.weekStartDate.localeCompare(a.weekStartDate));
}

async function supabaseGetSettings(context: StorageContext): Promise<GymSettings> {
  const { data, error } = await context.supabase
    .from("gym_settings")
    .select("settings")
    .eq("gym_id", context.gymId)
    .maybeSingle();
  if (error) throw error;
  const settings = (data as SupabaseSettings | null)?.settings;
  return settings
    ? { ...emptySettings(), ...settings }
    : emptySettings();
}

async function supabaseSaveSettings(context: StorageContext, settings: GymSettings) {
  const { error } = await context.supabase.from("gym_settings").upsert(
    { gym_id: context.gymId, settings, updated_at: new Date().toISOString() },
    { onConflict: "gym_id" },
  );
  if (error) throw error;
}

function supabaseFloorPlanPath(gymId: string) {
  return `${gymId}/floor-plan.png`;
}

async function supabaseGetFloorPlan(context: StorageContext) {
  const { data, error } = await context.supabase.storage
    .from("floor-plans")
    .download(supabaseFloorPlanPath(context.gymId));
  if (error?.statusCode === "404") return null;
  if (error) throw error;
  return Buffer.from(await data.arrayBuffer());
}

async function supabaseSaveFloorPlan(context: StorageContext, image: Buffer) {
  const { error } = await context.supabase.storage
    .from("floor-plans")
    .upload(supabaseFloorPlanPath(context.gymId), new Uint8Array(image), {
      contentType: "image/png",
      upsert: true,
    });
  if (error) throw error;
}

function localDirectory(gymName: string) {
  return path.join(process.cwd(), ".gymop-data", safeGymName(gymName));
}

function blobPath(gymName: string, week: string) {
  return `gymop/${safeGymName(gymName)}/${week}.json`;
}

function settingsFile(gymName: string) {
  return path.join(localDirectory(gymName), "settings.json");
}

function settingsBlob(gymName: string) {
  return `gymop/${safeGymName(gymName)}/settings.json`;
}

function floorPlanFile(gymName: string) {
  return path.join(localDirectory(gymName), "floor-plan.png");
}

function floorPlanBlob(gymName: string) {
  return `gymop/${safeGymName(gymName)}/floor-plan.png`;
}

function isMissingFile(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

export function olderThanFiveYears(week: string, today = new Date().toISOString().slice(0, 10)) {
  const date = new Date(`${week}T00:00:00Z`);
  const cutoff = new Date(`${today}T00:00:00Z`);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 5);
  return !Number.isNaN(date.getTime()) && date < cutoff;
}

async function getBlobText(pathname: string) {
  const result = await get(pathname, { access: "private", useCache: false });
  return result ? new Response(result.stream).text() : null;
}

export async function findWeek(
  gymName: string,
  week: string,
  context?: StorageContext,
): Promise<GymUpload | null> {
  if (context) return supabaseFindWeek(context, week);
  if (useBlobStorage()) {
    const text = await getBlobText(blobPath(gymName, week));
    return text ? (JSON.parse(text) as GymUpload) : null;
  }

  try {
    const text = await readFile(path.join(localDirectory(gymName), `${week}.json`), "utf8");
    return JSON.parse(text) as GymUpload;
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

export async function saveWeek(upload: GymUpload, context?: StorageContext) {
  if (context) return supabaseSaveWeek(context, upload);
  if (useBlobStorage()) {
    await put(blobPath(upload.gymName, upload.weekStartDate), JSON.stringify(upload), {
      access: "private",
      allowOverwrite: true,
      contentType: "application/json",
    });
    return;
  }

  const directory = localDirectory(upload.gymName);
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, `${upload.weekStartDate}.json`),
    JSON.stringify(upload, null, 2),
    "utf8",
  );
}

export async function listWeeks(gymName: string, context?: StorageContext): Promise<GymUpload[]> {
  if (context) return supabaseListWeeks(context);
  if (useBlobStorage()) {
    const prefix = `gymop/${safeGymName(gymName)}/`;
    const result = await list({ prefix });
    const records = result.blobs.filter((blob) => /^\d{4}-\d{2}-\d{2}\.json$/.test(path.posix.basename(blob.pathname)));
    const expired = records.filter((blob) => olderThanFiveYears(path.posix.basename(blob.pathname).slice(0, 10)));
    if (expired.length) await del(expired.map((blob) => blob.pathname));
    const uploads = await Promise.all(
      records
        .filter((blob) => !olderThanFiveYears(path.posix.basename(blob.pathname).slice(0, 10)))
        .map(async (blob) => {
          const data = await get(blob.url, { access: "private", useCache: false });
          return data ? (JSON.parse(await new Response(data.stream).text()) as GymUpload) : null;
        }),
    );
    return uploads
      .filter((item): item is GymUpload => item !== null)
      .sort((a, b) => b.weekStartDate.localeCompare(a.weekStartDate));
  }

  const fs = await import("node:fs/promises");
  let names: string[];
  try {
    names = await fs.readdir(localDirectory(gymName));
  } catch (error) {
    if (isMissingFile(error)) return [];
    throw error;
  }
  const uploads: GymUpload[] = [];
  for (const name of names) {
    if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(name)) continue;
    const week = name.slice(0, 10);
    if (olderThanFiveYears(week)) {
      await unlink(path.join(localDirectory(gymName), name));
      continue;
    }
    const text = await readFile(path.join(localDirectory(gymName), name), "utf8");
    uploads.push(JSON.parse(text) as GymUpload);
  }
  return uploads.sort((a, b) => b.weekStartDate.localeCompare(a.weekStartDate));
}

export async function getGymSettings(gymName: string, context?: StorageContext): Promise<GymSettings> {
  if (context) return supabaseGetSettings(context);
  if (useBlobStorage()) {
    const text = await getBlobText(settingsBlob(gymName));
    return text ? ({ ...emptySettings(), ...JSON.parse(text) } as GymSettings) : emptySettings();
  }
  try {
    const text = await readFile(settingsFile(gymName), "utf8");
    return { ...emptySettings(), ...JSON.parse(text) } as GymSettings;
  } catch (error) {
    if (isMissingFile(error)) return emptySettings();
    throw error;
  }
}

export async function saveGymSettings(gymName: string, settings: GymSettings, context?: StorageContext) {
  if (context) return supabaseSaveSettings(context, settings);
  if (useBlobStorage()) {
    await put(settingsBlob(gymName), JSON.stringify(settings), {
      access: "private",
      allowOverwrite: true,
      contentType: "application/json",
    });
    return;
  }
  const directory = localDirectory(gymName);
  await mkdir(directory, { recursive: true });
  await writeFile(settingsFile(gymName), JSON.stringify(settings, null, 2), "utf8");
}

export async function getFloorPlan(gymName: string, context?: StorageContext) {
  if (context) return supabaseGetFloorPlan(context);
  if (useBlobStorage()) {
    const result = await get(floorPlanBlob(gymName), { access: "private", useCache: false });
    return result ? Buffer.from(await new Response(result.stream).arrayBuffer()) : null;
  }
  try {
    return await readFile(floorPlanFile(gymName));
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

export async function saveFloorPlan(gymName: string, image: Buffer, context?: StorageContext) {
  if (context) return supabaseSaveFloorPlan(context, image);
  if (useBlobStorage()) {
    await put(floorPlanBlob(gymName), image, {
      access: "private",
      allowOverwrite: true,
      contentType: "image/png",
    });
    return;
  }
  const directory = localDirectory(gymName);
  await mkdir(directory, { recursive: true });
  await writeFile(floorPlanFile(gymName), image);
}
