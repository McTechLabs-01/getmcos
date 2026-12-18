import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getUsage } from "@/lib/admin.server";
import type { Profile } from "@/lib/types";

export const getMyAccount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.from("profiles").select("id,email,display_name,avatar_path,plan,storage_quota_bytes,disabled_at,created_at").eq("id", context.userId).single();
    if (error || !data) throw new Error("Your account profile could not be loaded.");
    if (data.disabled_at) throw new Error("This account is disabled. Please contact Support.");
    const [usedBytes, { data: admin }] = await Promise.all([
      getUsage(context.supabase, context.userId),
      context.supabase.rpc("is_admin", { _user_id: context.userId }),
    ]);
    return { profile: data as Profile, usedBytes, isAdmin: Boolean(admin) };
  });

export const updateProfile = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({
    displayName: z.string().trim().min(2, "Use at least 2 characters.").max(60, "Keep your display name under 60 characters."),
    avatarPath: z.string().trim().max(500).nullable(),
  }).parse(input))
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    if (data.avatarPath && !data.avatarPath.startsWith(`${context.userId}/`)) throw new Error("That avatar does not belong to your account.");
    const { error } = await context.supabase.from("profiles").update({ display_name: data.displayName, avatar_path: data.avatarPath }).eq("id", context.userId);
    if (error) throw new Error("Your profile could not be saved. Please try again.");
    return { success: true };
  });

export const deleteMyAccount = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ confirmation: z.literal("DELETE") }).parse(input))
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const paths: string[] = [];
    let offset = 0;
    while (true) {
      const { data, error } = await supabaseAdmin.from("cloud_files").select("storage_path").eq("user_id", context.userId).range(offset, offset + 999);
      if (error) throw new Error("Your cloud files could not be prepared for deletion.");
      paths.push(...(data ?? []).map((file) => file.storage_path));
      if (!data || data.length < 1000) break;
      offset += data.length;
    }
    if (paths.length) await supabaseAdmin.storage.from("cloud-files").remove(paths);
    const { data: profile } = await supabaseAdmin.from("profiles").select("avatar_path").eq("id", context.userId).single();
    if (profile?.avatar_path) await supabaseAdmin.storage.from("avatars").remove([profile.avatar_path]);
    const { error } = await supabaseAdmin.auth.admin.deleteUser(context.userId);
    if (error) throw new Error("Your account could not be deleted. Please contact Support.");
    return { success: true };
  });
