import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export async function assertAdmin(supabase: SupabaseClient<Database>, userId: string): Promise<void> {
  const { data, error } = await supabase.rpc("is_admin", { _user_id: userId });
  if (error || !data) throw new Error("Admin access is required for this action.");
}

export async function getUsage(supabase: SupabaseClient<Database>, userId: string): Promise<number> {
  const { data, error } = await supabase.rpc("get_storage_usage", { _user_id: userId });
  if (error) throw new Error("Storage usage could not be calculated.");
  return Number(data ?? 0);
}
