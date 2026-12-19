import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Activation, Device, KeySummary, Release } from "@/lib/types";

// App-internal platform actions (devices, product keys, downloads, settings
// backups). Everything is scoped to the signed-in user; the service-role
// client and key cryptography are loaded dynamically inside handlers so no
// server-only code ships to the browser.

const deviceColumns = "id,user_id,device_name,model,mcos_version,last_seen_at,removed_at,created_at";
const keyColumns = "id,user_id,release_id,last_group,status,device_limit,created_at,revoked_at";
const releaseColumns =
  "id,version,notes,released_at,iso_url,iso_sha256,iso_size_bytes,iso_storage_path,usb_url,is_published";

async function assertAccountActive(userId: string): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("disabled_at")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) throw new Error("Your account profile could not be loaded.");
  if (data.disabled_at) throw new Error("This account is disabled. Please contact Support.");
}

export const listDevices = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("devices")
      .select(deviceColumns)
      .eq("user_id", context.userId)
      .is("removed_at", null)
      .order("last_seen_at", { ascending: false });
    if (error) throw new Error("Your devices could not be loaded.");
    return (data ?? []) as Device[];
  });

export const renameDevice = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        deviceId: z.string().uuid(),
        deviceName: z
          .string()
          .trim()
          .min(1, "Give the device a name.")
          .max(80, "Keep the device name under 80 characters."),
      })
      .parse(input),
  )
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const { data: device, error } = await context.supabase
      .from("devices")
      .update({ device_name: data.deviceName })
      .eq("id", data.deviceId)
      .eq("user_id", context.userId)
      .is("removed_at", null)
      .select(deviceColumns)
      .maybeSingle();
    if (error) throw new Error("That device could not be renamed.");
    if (!device) throw new Error("That device was not found.");
    return device as Device;
  });

export const removeDevice = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ deviceId: z.string().uuid() }).parse(input))
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const now = new Date().toISOString();
    const { data: device, error } = await supabaseAdmin
      .from("devices")
      .update({ removed_at: now })
      .eq("id", data.deviceId)
      .eq("user_id", context.userId)
      .is("removed_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw new Error("That device could not be removed.");
    if (!device) throw new Error("That device was not found.");
    // Removing a device also ends its activation and any live tokens.
    await Promise.all([
      supabaseAdmin
        .from("activations")
        .update({ revoked_at: now })
        .eq("device_id", data.deviceId)
        .eq("user_id", context.userId)
        .is("revoked_at", null),
      supabaseAdmin
        .from("activation_tokens")
        .update({ revoked_at: now })
        .eq("device_id", data.deviceId)
        .eq("user_id", context.userId)
        .is("revoked_at", null),
    ]);
    return { success: true };
  });

export type KeyWithActivations = KeySummary & { activations: Activation[] };

export const listMyKeys = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [keysResult, activationsResult, devicesResult] = await Promise.all([
      supabaseAdmin
        .from("product_keys")
        .select(keyColumns)
        .eq("user_id", context.userId)
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("activations")
        .select("id,key_id,device_id,created_at,revoked_at")
        .eq("user_id", context.userId)
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("devices")
        .select("id,device_name,model")
        .eq("user_id", context.userId),
    ]);
    if (keysResult.error || activationsResult.error || devicesResult.error) {
      throw new Error("Your product keys could not be loaded.");
    }
    const keys = keysResult.data ?? [];

    const releaseIds = [...new Set(keys.map((key) => key.release_id).filter(Boolean))] as string[];
    const versionByRelease = new Map<string, string>();
    if (releaseIds.length) {
      const { data: releases } = await supabaseAdmin
        .from("releases")
        .select("id,version")
        .in("id", releaseIds);
      for (const release of releases ?? []) versionByRelease.set(release.id, release.version);
    }

    const deviceById = new Map((devicesResult.data ?? []).map((device) => [device.id, device]));
    const activationsByKey = new Map<string, Activation[]>();
    for (const activation of activationsResult.data ?? []) {
      const device = deviceById.get(activation.device_id);
      const entry: Activation = {
        ...activation,
        device_name: device?.device_name ?? "Removed device",
        model: device?.model ?? "",
      };
      const list = activationsByKey.get(activation.key_id) ?? [];
      list.push(entry);
      activationsByKey.set(activation.key_id, list);
    }

    return keys.map((key) => ({
      ...(key as KeySummary),
      version: key.release_id ? (versionByRelease.get(key.release_id) ?? null) : null,
      activations: activationsByKey.get(key.id) ?? [],
    })) as KeyWithActivations[];
  });

export const revealMyKey = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ keyId: z.string().uuid() }).parse(input))
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    await assertAccountActive(context.userId);
    const [{ supabaseAdmin }, { decryptProductKey }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("@/lib/keys.server"),
    ]);
    const { data: key, error } = await supabaseAdmin
      .from("product_keys")
      .select("id,key_ciphertext,last_group,status")
      .eq("id", data.keyId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (error) throw new Error("That product key could not be loaded.");
    if (!key) throw new Error("That product key was not found.");
    return {
      id: key.id,
      key: await decryptProductKey(key.key_ciphertext),
      lastGroup: key.last_group,
      status: key.status as KeySummary["status"],
    };
  });

/** Claim (or recover) the signed-in user's personal product key. Unlike
 * claimDownload this needs no published release, so a key can always be
 * issued from My Keys. Idempotent: returns the existing active key, and
 * repairs rows whose ciphertext is a placeholder (seeded by migration)
 * by rotating in fresh key material. */
export const claimProductKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAccountActive(context.userId);
    const [{ supabaseAdmin }, keys] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("@/lib/keys.server"),
    ]);
    const { data: existing, error } = await supabaseAdmin
      .from("product_keys")
      .select("id,key_ciphertext,last_group,device_limit")
      .eq("user_id", context.userId)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error("Your product key could not be loaded.");
    if (existing) {
      try {
        const key = await keys.decryptProductKey(existing.key_ciphertext);
        return { key, keyId: existing.id, lastGroup: existing.last_group, deviceLimit: existing.device_limit, created: false };
      } catch {
        const material = await keys.createProductKeyMaterial();
        const { error: updateError } = await supabaseAdmin
          .from("product_keys")
          .update({ key_hash: material.keyHash, key_ciphertext: material.keyCiphertext, last_group: material.lastGroup })
          .eq("id", existing.id)
          .eq("user_id", context.userId);
        if (updateError) throw new Error("Your product key could not be repaired.");
        return { key: material.key, keyId: existing.id, lastGroup: material.lastGroup, deviceLimit: existing.device_limit, created: true };
      }
    }
    const material = await keys.createProductKeyMaterial();
    const { data: created, error: createError } = await supabaseAdmin
      .from("product_keys")
      .insert({ user_id: context.userId, release_id: null, key_hash: material.keyHash, key_ciphertext: material.keyCiphertext, last_group: material.lastGroup })
      .select("id,device_limit")
      .single();
    if (createError || !created) throw new Error("Your product key could not be created.");
    return { key: material.key, keyId: created.id, lastGroup: material.lastGroup, deviceLimit: created.device_limit, created: true };
  });

export const deactivateDevice = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        activationId: z.string().uuid().optional(),
        deviceId: z.string().uuid().optional(),
      })
      .refine((value) => Boolean(value.activationId || value.deviceId), {
        message: "Choose a device to deactivate.",
      })
      .parse(input),
  )
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const now = new Date().toISOString();

    let query = supabaseAdmin
      .from("activations")
      .select("id,device_id,key_id")
      .eq("user_id", context.userId)
      .is("revoked_at", null);
    if (data.activationId) query = query.eq("id", data.activationId);
    if (data.deviceId) query = query.eq("device_id", data.deviceId);
    const { data: activations, error: findError } = await query;
    if (findError) throw new Error("That activation could not be loaded.");
    if (!activations?.length) throw new Error("That device is not activated.");

    const { error } = await supabaseAdmin
      .from("activations")
      .update({ revoked_at: now })
      .in(
        "id",
        activations.map((activation) => activation.id),
      )
      .eq("user_id", context.userId);
    if (error) throw new Error("That device could not be deactivated.");

    await supabaseAdmin
      .from("activation_tokens")
      .update({ revoked_at: now })
      .in(
        "device_id",
        [...new Set(activations.map((activation) => activation.device_id))],
      )
      .eq("user_id", context.userId)
      .is("revoked_at", null);

    return { success: true, deactivated: activations.length };
  });

/**
 * Claim a download of a published release: reuses the account's existing
 * active product key (creating one on first download), records the download
 * event, and returns the plaintext key plus a signed ISO URL when the ISO
 * lives in storage, or the release's external iso_url otherwise.
 */
export const claimDownload = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ releaseId: z.string().uuid() }).parse(input))
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    await assertAccountActive(context.userId);
    const [{ supabaseAdmin }, keys] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("@/lib/keys.server"),
    ]);

    const { data: release, error: releaseError } = await supabaseAdmin
      .from("releases")
      .select(releaseColumns)
      .eq("id", data.releaseId)
      .eq("is_published", true)
      .maybeSingle();
    if (releaseError) throw new Error("That release could not be loaded.");
    if (!release) throw new Error("That release is not available for download.");

    const { data: existingKey, error: keyError } = await supabaseAdmin
      .from("product_keys")
      .select("id,key_ciphertext,last_group,device_limit")
      .eq("user_id", context.userId)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (keyError) throw new Error("Your product key could not be loaded.");

    let keyId: string;
    let plaintextKey: string;
    let lastGroup: string;
    let deviceLimit: number;
    if (existingKey) {
      keyId = existingKey.id;
      lastGroup = existingKey.last_group;
      deviceLimit = existingKey.device_limit;
      plaintextKey = await keys.decryptProductKey(existingKey.key_ciphertext);
    } else {
      const material = await keys.createProductKeyMaterial();
      const { data: created, error: createError } = await supabaseAdmin
        .from("product_keys")
        .insert({
          user_id: context.userId,
          release_id: release.id,
          key_hash: material.keyHash,
          key_ciphertext: material.keyCiphertext,
          last_group: material.lastGroup,
        })
        .select("id,device_limit")
        .single();
      if (createError || !created) throw new Error("Your product key could not be created.");
      keyId = created.id;
      lastGroup = material.lastGroup;
      deviceLimit = created.device_limit;
      plaintextKey = material.key;
    }

    const { error: eventError } = await supabaseAdmin.from("download_events").insert({
      user_id: context.userId,
      key_id: keyId,
      release_id: release.id,
    });
    if (eventError) throw new Error("Your download could not be recorded. Please try again.");

    let downloadUrl: string | null = release.iso_url;
    let downloadExpiresAt: string | null = null;
    if (release.iso_storage_path) {
      const expiresInSeconds = 60 * 60;
      const { data: signed, error: signError } = await supabaseAdmin.storage
        .from("mcos-releases")
        .createSignedUrl(release.iso_storage_path, expiresInSeconds);
      if (signError || !signed?.signedUrl) {
        throw new Error("A download link could not be created. Please try again.");
      }
      downloadUrl = signed.signedUrl;
      downloadExpiresAt = new Date(Date.now() + expiresInSeconds * 1000).toISOString();
    }

    const { iso_storage_path: _storagePath, is_published: _published, ...publicRelease } = release;
    return {
      key: plaintextKey,
      keyId,
      lastGroup,
      deviceLimit,
      release: publicRelease as Release,
      downloadUrl,
      isoUrl: downloadUrl,
      downloadExpiresAt,
    };
  });

export const listSettingsBackups = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [backupsResult, devicesResult] = await Promise.all([
      supabaseAdmin
        .from("settings_backups")
        .select("id,device_id,blob,created_at,updated_at")
        .eq("user_id", context.userId)
        .order("updated_at", { ascending: false }),
      supabaseAdmin.from("devices").select("id,device_name,model").eq("user_id", context.userId),
    ]);
    if (backupsResult.error || devicesResult.error) {
      throw new Error("Your settings backups could not be loaded.");
    }
    const deviceById = new Map((devicesResult.data ?? []).map((device) => [device.id, device]));
    return (backupsResult.data ?? []).map((backup) => ({
      ...backup,
      device_name: deviceById.get(backup.device_id)?.device_name ?? "Removed device",
      model: deviceById.get(backup.device_id)?.model ?? "",
    }));
  });
