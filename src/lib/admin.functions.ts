import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertAdmin } from "@/lib/admin.server";
import type { ContentBlock, KeySummary, Profile, Release } from "@/lib/types";

// Every function here requires a signed-in admin. assertAdmin runs against the
// caller's own (RLS-scoped) client first; only then do we load the service-role
// client, dynamically, so it never ships to the browser.

type AdminContext = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any;
  userId: string;
};

async function adminClient(context: AdminContext) {
  await assertAdmin(context.supabase, context.userId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

const idSchema = z.string().uuid("That record id is not valid.");

// Empty string / null / missing all become null, so forms can send blanks.
const optionalUrl = z
  .union([z.literal(""), z.string().trim().url("Enter a full URL starting with https://"), z.null()])
  .optional()
  .transform((value) => (value ? value : null));

const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((value) => (value ? value : null));

const optionalSha256 = z
  .union([
    z.literal(""),
    z
      .string()
      .trim()
      .regex(/^[a-fA-F0-9]{64}$/, "A SHA-256 checksum is 64 hexadecimal characters."),
    z.null(),
  ])
  .optional()
  .transform((value) => (value ? value.toLowerCase() : null));

export type SupportMessage = {
  id: string;
  name: string;
  email: string;
  message: string;
  status: string;
  created_at: string;
};

export type AdminOverview = {
  stats: {
    downloads: number;
    activations: number;
    activeActivations: number;
    users: number;
    keys: number;
    activeKeys: number;
    openSupport: number;
    releases: number;
    publishedReleases: number;
    contentBlocks: number;
  };
  supportMessages: SupportMessage[];
  users: Profile[];
  keys: KeySummary[];
  contentBlocks: ContentBlock[];
  releases: Release[];
  recentDownloads: Array<{
    id: string;
    email: string;
    version: string | null;
    created_at: string;
  }>;
};

export const getAdminOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AdminOverview> => {
    const supabaseAdmin = await adminClient(context);

    const count = (table: "download_events" | "activations" | "profiles" | "product_keys" | "support_messages" | "releases" | "site_content") =>
      supabaseAdmin.from(table).select("*", { count: "exact", head: true });

    const [
      downloadsCount,
      activationsCount,
      activeActivationsCount,
      usersCount,
      keysCount,
      activeKeysCount,
      openSupportCount,
      releasesCount,
      publishedReleasesCount,
      contentCount,
      support,
      users,
      keys,
      contentBlocks,
      releases,
      recentDownloads,
    ] = await Promise.all([
      count("download_events"),
      count("activations"),
      supabaseAdmin.from("activations").select("*", { count: "exact", head: true }).is("revoked_at", null),
      count("profiles"),
      count("product_keys"),
      supabaseAdmin.from("product_keys").select("*", { count: "exact", head: true }).eq("status", "active"),
      supabaseAdmin.from("support_messages").select("*", { count: "exact", head: true }).in("status", ["new", "open", "in_progress"]),
      count("releases"),
      supabaseAdmin.from("releases").select("*", { count: "exact", head: true }).eq("is_published", true),
      count("site_content"),
      supabaseAdmin
        .from("support_messages")
        .select("id,name,email,message,status,created_at")
        .order("created_at", { ascending: false })
        .limit(100),
      supabaseAdmin
        .from("profiles")
        .select("id,email,display_name,avatar_path,plan,storage_quota_bytes,disabled_at,created_at")
        .order("created_at", { ascending: false })
        .limit(200),
      supabaseAdmin
        .from("product_keys")
        .select("id,user_id,release_id,last_group,status,device_limit,created_at,revoked_at")
        .order("created_at", { ascending: false })
        .limit(200),
      supabaseAdmin
        .from("site_content")
        .select("id,page,section,title,body,icon,sort_order,updated_at")
        .order("page")
        .order("section")
        .order("sort_order")
        .order("created_at"),
      supabaseAdmin
        .from("releases")
        .select("id,version,notes,released_at,iso_url,iso_sha256,iso_size_bytes,iso_storage_path,usb_url,is_published")
        .order("released_at", { ascending: false })
        .order("id"),
      supabaseAdmin
        .from("download_events")
        .select("id,user_id,release_id,created_at")
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

    const results = [
      downloadsCount, activationsCount, activeActivationsCount, usersCount, keysCount,
      activeKeysCount, openSupportCount, releasesCount, publishedReleasesCount, contentCount,
      support, users, keys, contentBlocks, releases, recentDownloads,
    ];
    if (results.some((result) => result.error)) {
      throw new Error("The admin overview could not be loaded. Please try again.");
    }

    const userRows = (users.data ?? []) as Profile[];
    const releaseRows = (releases.data ?? []) as Release[];
    const keyRows = keys.data ?? [];
    const downloadRows = recentDownloads.data ?? [];

    // Key/download owners may fall outside the capped user list, so look up any
    // missing emails directly instead of showing blanks.
    const emailById = new Map(userRows.map((user) => [user.id, user.email]));
    const missingIds = [...new Set([...keyRows, ...downloadRows].map((row) => row.user_id))].filter(
      (id) => !emailById.has(id),
    );
    if (missingIds.length) {
      const { data: extraProfiles } = await supabaseAdmin.from("profiles").select("id,email").in("id", missingIds);
      for (const profile of extraProfiles ?? []) emailById.set(profile.id, profile.email);
    }
    const versionById = new Map(releaseRows.map((release) => [release.id, release.version]));

    return {
      stats: {
        downloads: downloadsCount.count ?? 0,
        activations: activationsCount.count ?? 0,
        activeActivations: activeActivationsCount.count ?? 0,
        users: usersCount.count ?? 0,
        keys: keysCount.count ?? 0,
        activeKeys: activeKeysCount.count ?? 0,
        openSupport: openSupportCount.count ?? 0,
        releases: releasesCount.count ?? 0,
        publishedReleases: publishedReleasesCount.count ?? 0,
        contentBlocks: contentCount.count ?? 0,
      },
      supportMessages: (support.data ?? []) as SupportMessage[],
      users: userRows,
      keys: keyRows.map((key) => ({
        ...key,
        status: key.status === "revoked" ? ("revoked" as const) : ("active" as const),
        email: emailById.get(key.user_id) ?? "Unknown account",
        version: key.release_id ? (versionById.get(key.release_id) ?? null) : null,
      })),
      contentBlocks: (contentBlocks.data ?? []) as ContentBlock[],
      releases: releaseRows,
      recentDownloads: downloadRows.map((download) => ({
        id: download.id,
        email: emailById.get(download.user_id) ?? "Unknown account",
        version: versionById.get(download.release_id) ?? null,
        created_at: download.created_at,
      })),
    };
  });

export const saveContentBlock = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        id: idSchema.nullable().optional(),
        page: z.string().trim().min(1, "Choose a page.").max(40),
        section: z.string().trim().min(1, "Choose a section.").max(40),
        title: z.string().trim().min(1, "Give the block a title.").max(200),
        body: z.string().trim().max(10000),
        icon: z.string().trim().min(1).max(60),
        sortOrder: z.number().int().min(-10000).max(10000),
      })
      .parse(input),
  )
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await adminClient(context);
    const row = {
      page: data.page,
      section: data.section,
      title: data.title,
      body: data.body,
      icon: data.icon,
      sort_order: data.sortOrder,
      updated_at: new Date().toISOString(),
    };
    const query = data.id
      ? supabaseAdmin.from("site_content").update(row).eq("id", data.id)
      : supabaseAdmin.from("site_content").insert(row);
    const { data: saved, error } = await query
      .select("id,page,section,title,body,icon,sort_order,updated_at")
      .single();
    if (error || !saved) throw new Error("That content block could not be saved. Please try again.");
    return { block: saved as ContentBlock };
  });

export const deleteContentBlock = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ id: idSchema }).parse(input))
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await adminClient(context);
    const { error } = await supabaseAdmin.from("site_content").delete().eq("id", data.id);
    if (error) throw new Error("That content block could not be deleted. Please try again.");
    return { success: true };
  });

export const saveRelease = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        id: idSchema.nullable().optional(),
        version: z.string().trim().min(1, "Enter a version, like 1.16.0.").max(40),
        notes: z.string().trim().max(10000),
        isoUrl: optionalUrl,
        isoSha256: optionalSha256,
        isoSizeBytes: z.number().int().nonnegative().nullable().optional().transform((v) => v ?? null),
        usbUrl: optionalUrl,
        isoStoragePath: optionalText(500),
        isPublished: z.boolean(),
        releasedAt: z
          .string()
          .trim()
          .min(1, "Choose a release date.")
          .refine((value) => !Number.isNaN(Date.parse(value)), "That release date is not valid.")
          .transform((value) => new Date(value).toISOString()),
      })
      .parse(input),
  )
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await adminClient(context);
    const row = {
      version: data.version,
      notes: data.notes,
      iso_url: data.isoUrl,
      iso_sha256: data.isoSha256,
      iso_size_bytes: data.isoSizeBytes,
      usb_url: data.usbUrl,
      iso_storage_path: data.isoStoragePath,
      is_published: data.isPublished,
      released_at: data.releasedAt,
      updated_at: new Date().toISOString(),
    };
    const query = data.id
      ? supabaseAdmin.from("releases").update(row).eq("id", data.id)
      : supabaseAdmin.from("releases").insert(row);
    const { data: saved, error } = await query
      .select("id,version,notes,released_at,iso_url,iso_sha256,iso_size_bytes,iso_storage_path,usb_url,is_published")
      .single();
    if (error || !saved) throw new Error("That release could not be saved. Please try again.");
    return { release: saved as Release };
  });

export const deleteRelease = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ id: idSchema }).parse(input))
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await adminClient(context);
    const { error } = await supabaseAdmin.from("releases").delete().eq("id", data.id);
    if (error) {
      throw new Error(
        "That release could not be deleted. If people have already downloaded it, unpublish it instead so their keys and history stay intact.",
      );
    }
    return { success: true };
  });

export const updateUserAdmin = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        userId: idSchema,
        quotaGB: z.number().min(0, "Quota cannot be negative.").max(10000),
        plan: z.string().trim().min(1, "Enter a plan name.").max(40),
        disabled: z.boolean(),
      })
      .parse(input),
  )
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    if (data.disabled && data.userId === context.userId) {
      throw new Error("You cannot disable your own admin account.");
    }
    const supabaseAdmin = await adminClient(context);
    const { data: saved, error } = await supabaseAdmin
      .from("profiles")
      .update({
        storage_quota_bytes: Math.round(data.quotaGB * 1024 ** 3),
        plan: data.plan,
        disabled_at: data.disabled ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.userId)
      .select("id,email,display_name,avatar_path,plan,storage_quota_bytes,disabled_at,created_at")
      .single();
    if (error || !saved) throw new Error("That user could not be updated. Please try again.");
    return { user: saved as Profile };
  });

export const issueKeyAdmin = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(255),
        deviceLimit: z.number().int().min(1).max(100).optional().default(3),
      })
      .parse(input),
  )
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await adminClient(context);
    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("id,email,disabled_at")
      .eq("email", data.email)
      .maybeSingle();
    if (profileError) throw new Error("That account could not be looked up. Please try again.");
    if (!profile) {
      throw new Error("No McOS account uses that email yet. Ask them to sign up first, then issue the key.");
    }
    if (profile.disabled_at) throw new Error("That account is disabled. Re-enable it before issuing a key.");

    // Key material is generated and protected only in keys.server.ts, loaded
    // dynamically so secrets never reach the browser bundle.
    const { createProductKeyMaterial } = await import("@/lib/keys.server");

    // Retry on the (vanishingly unlikely) unique-hash collision.
    for (let attempt = 0; attempt < 5; attempt++) {
      const material = await createProductKeyMaterial();
      const { data: saved, error } = await supabaseAdmin
        .from("product_keys")
        .insert({
          user_id: profile.id,
          release_id: null,
          key_hash: material.keyHash,
          key_ciphertext: material.keyCiphertext,
          last_group: material.lastGroup,
          device_limit: data.deviceLimit,
          status: "active",
        })
        .select("id,last_group,device_limit,created_at")
        .single();
      if (!error && saved) {
        // The full key is returned exactly once, here. Lists only ever show the
        // last group; the owner can re-read their key through their account.
        return {
          key: material.key,
          id: saved.id,
          lastGroup: saved.last_group,
          deviceLimit: saved.device_limit,
          email: profile.email,
        };
      }
      if (error && error.code !== "23505") break;
    }
    throw new Error("That product key could not be issued. Please try again.");
  });

export const revokeKeyAdmin = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ id: idSchema }).parse(input))
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await adminClient(context);
    const now = new Date().toISOString();
    const { error } = await supabaseAdmin
      .from("product_keys")
      .update({ status: "revoked", revoked_at: now })
      .eq("id", data.id);
    if (error) throw new Error("That key could not be revoked. Please try again.");
    // Revoking the key also ends its live activations and tokens, so McOS PCs
    // fall back to unactivated on their next validation instead of coasting.
    await Promise.all([
      supabaseAdmin.from("activations").update({ revoked_at: now }).eq("key_id", data.id).is("revoked_at", null),
      supabaseAdmin.from("activation_tokens").update({ revoked_at: now }).eq("key_id", data.id).is("revoked_at", null),
    ]);
    return { success: true };
  });

export const setSupportStatus = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        id: idSchema,
        status: z.enum(["new", "open", "in_progress", "resolved", "closed"]),
      })
      .parse(input),
  )
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await adminClient(context);
    const { error } = await supabaseAdmin.from("support_messages").update({ status: data.status }).eq("id", data.id);
    if (error) throw new Error("That support message could not be updated. Please try again.");
    return { success: true };
  });

export type Wallpaper = {
  id: string;
  name: string;
  type: "video" | "image" | "gif";
  url: string;
  thumb_url: string | null;
  season:
    | "winter" | "christmas" | "newyear" | "spring" | "summer" | "fall"
    | "halloween" | "valentine" | null;
  is_published: boolean;
  created_at: string;
};

// wallpapers is not in the generated Database types yet (same pattern as
// notes in the public API), so query it through an untyped client.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function wallpapersDb(supabaseAdmin: unknown): any {
  return supabaseAdmin;
}

const WALLPAPER_COLUMNS = "id,name,type,url,thumb_url,season,is_published,created_at";
export const WALLPAPER_SEASONS = [
  "winter", "christmas", "newyear", "spring", "summer", "fall", "halloween", "valentine",
] as const;

export const listWallpapersAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ wallpapers: Wallpaper[] }> => {
    const supabaseAdmin = await adminClient(context);
    const { data, error } = await wallpapersDb(supabaseAdmin)
      .from("wallpapers")
      .select(WALLPAPER_COLUMNS)
      .order("created_at", { ascending: false })
      .order("id")
      .limit(200);
    if (error) throw new Error("The wallpaper catalog could not be loaded. Please try again.");
    return { wallpapers: (data ?? []) as Wallpaper[] };
  });

export const saveWallpaper = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        id: idSchema.nullable().optional(),
        name: z.string().trim().min(1, "Give the wallpaper a name.").max(160),
        type: z.enum(["video", "image", "gif"]),
        url: z.string().trim().url("Enter a full URL starting with https://").max(2048),
        thumbUrl: optionalUrl,
        season: z.enum(WALLPAPER_SEASONS).nullable().optional(),
        isPublished: z.boolean(),
      })
      .parse(input),
  )
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await adminClient(context);
    const row = {
      name: data.name,
      type: data.type,
      url: data.url,
      thumb_url: data.thumbUrl,
      // Only touch season when the caller sent it, so older clients saving
      // a wallpaper do not clear its season tag.
      ...(data.season !== undefined ? { season: data.season } : {}),
      is_published: data.isPublished,
      updated_at: new Date().toISOString(),
    };
    const query = data.id
      ? wallpapersDb(supabaseAdmin).from("wallpapers").update(row).eq("id", data.id)
      : wallpapersDb(supabaseAdmin).from("wallpapers").insert(row);
    const { data: saved, error } = await query.select(WALLPAPER_COLUMNS).single();
    if (error || !saved) {
      throw new Error(
        "That wallpaper could not be saved. Check the URL is not already in the catalog, then try again.",
      );
    }
    return { wallpaper: saved as Wallpaper };
  });

export const deleteWallpaper = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ id: idSchema }).parse(input))
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await adminClient(context);
    const { error } = await wallpapersDb(supabaseAdmin).from("wallpapers").delete().eq("id", data.id);
    if (error) throw new Error("That wallpaper could not be deleted. Please try again.");
    return { success: true };
  });

// --- Ribbon City AAA game patches (game_releases, migration 0011) ---
export type GameRelease = {
  id: string; game: string; version: string; channel: string; notes: string;
  mcapp_url: string | null; exe_url: string | null; deb_url: string | null;
  sha256: string | null; size_bytes: number | null; mandatory: boolean;
  is_published: boolean; released_at: string; created_at: string;
};
const GAME_RELEASE_COLUMNS =
  "id,game,version,channel,notes,mcapp_url,exe_url,deb_url,sha256,size_bytes,mandatory,is_published,released_at,created_at";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function gameDb(supabaseAdmin: unknown): any { return supabaseAdmin; }

export const listGameReleasesAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ releases: GameRelease[] }> => {
    const supabaseAdmin = await adminClient(context);
    const { data, error } = await gameDb(supabaseAdmin)
      .from("game_releases").select(GAME_RELEASE_COLUMNS)
      .order("released_at", { ascending: false }).order("id").limit(100);
    if (error) throw new Error("Game patches could not be loaded. Has migration 0011 run?");
    return { releases: (data ?? []) as GameRelease[] };
  });

export const saveGameRelease = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z.object({
      id: idSchema.nullable().optional(),
      version: z.string().trim().min(1, "Give the patch a version.").max(80),
      channel: z.enum(["stable", "preview"]),
      notes: z.string().trim().max(8000),
      mcappUrl: optionalUrl, exeUrl: optionalUrl, debUrl: optionalUrl,
      sha256: optionalText(128),
      sizeBytes: z.number().int().min(0).nullable().optional(),
      mandatory: z.boolean(), isPublished: z.boolean(),
    }).parse(input),
  )
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await adminClient(context);
    const row = {
      game: "ribbon-city", version: data.version, channel: data.channel, notes: data.notes,
      mcapp_url: data.mcappUrl, exe_url: data.exeUrl, deb_url: data.debUrl,
      sha256: data.sha256, size_bytes: data.sizeBytes ?? null,
      mandatory: data.mandatory, is_published: data.isPublished,
      released_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    const query = data.id
      ? gameDb(supabaseAdmin).from("game_releases").update(row).eq("id", data.id)
      : gameDb(supabaseAdmin).from("game_releases").insert(row);
    const { data: saved, error } = await query.select(GAME_RELEASE_COLUMNS).single();
    if (error || !saved) throw new Error("That patch could not be saved. Check the version/channel is not already published.");
    return { release: saved as GameRelease };
  });

export const deleteGameRelease = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ id: idSchema }).parse(input))
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await adminClient(context);
    const { error } = await gameDb(supabaseAdmin).from("game_releases").delete().eq("id", data.id);
    if (error) throw new Error("That patch could not be deleted. Please try again.");
    return { success: true };
  });
