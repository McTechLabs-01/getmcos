import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { ContentBlock, Release } from "@/lib/types";

export const getSiteContent = createServerFn({ method: "GET" })
  .inputValidator((page) => z.string().trim().min(1).max(40).parse(page))
  .handler(async ({ data: page }) => {
    const { data, error } = await supabase.from("site_content").select("id,page,section,title,body,icon,sort_order,updated_at").eq("page", page).order("sort_order").order("created_at");
    if (error) throw new Error("We could not load this page. Please try again.");
    return (data ?? []) as ContentBlock[];
  });

export const getReleases = createServerFn({ method: "GET" }).handler(async () => {
  const { data, error } = await supabase.from("releases").select("id,version,notes,released_at,iso_url,iso_sha256,iso_size_bytes,usb_url").eq("is_published", true).order("released_at", { ascending: false }).order("id");
  if (error) throw new Error("We could not load the release list. Please try again.");
  return (data ?? []) as Release[];
});

export const getLatestRelease = createServerFn({ method: "GET" }).handler(async () => {
  const { data, error } = await supabase.from("releases").select("id,version,notes,released_at,iso_url,iso_sha256,iso_size_bytes,usb_url").eq("is_published", true).order("released_at", { ascending: false }).order("id").limit(1).maybeSingle();
  if (error) throw new Error("We could not load the latest release. Please try again.");
  return (data ?? null) as Release | null;
});
