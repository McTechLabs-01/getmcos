import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Profile } from "@/lib/types";

type AuthContextValue = {
  user: User | null;
  profile: Profile | null;
  isAdmin: boolean;
  avatarUrl: string | null;
  loading: boolean;
  accountError: string | null;
  refreshProfile: () => Promise<void>;
  signOut: (everywhere?: boolean) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [accountError, setAccountError] = useState<string | null>(null);

  const loadProfile = useCallback(async (userId: string) => {
    const [{ data: profileData }, { data: adminData }] = await Promise.all([
      supabase.from("profiles").select("id,email,display_name,avatar_path,plan,storage_quota_bytes,disabled_at,created_at").eq("id", userId).single(),
      supabase.rpc("is_admin", { _user_id: userId }),
    ]);
    const nextProfile = profileData as Profile | null;
    if (nextProfile?.disabled_at) {
      setAccountError("This account is disabled. Contact Mc|Tech|Labs through Support.");
      await supabase.auth.signOut();
      setUser(null);
      setProfile(null);
      setIsAdmin(false);
      return;
    }
    setProfile(nextProfile);
    setIsAdmin(Boolean(adminData));
    if (nextProfile?.avatar_path) {
      const { data } = await supabase.storage.from("avatars").createSignedUrl(nextProfile.avatar_path, 3600);
      setAvatarUrl(data?.signedUrl ?? null);
    } else {
      setAvatarUrl(null);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    void supabase.auth.getUser().then(async ({ data }) => {
      if (!mounted) return;
      setUser(data.user);
      if (data.user) await loadProfile(data.user.id);
      if (mounted) setLoading(false);
    }).catch(() => { if (mounted) setLoading(false); });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      setUser(session?.user ?? null);
      if (session?.user) {
        window.setTimeout(() => { void loadProfile(session.user.id); }, 0);
      } else {
        setProfile(null);
        setIsAdmin(false);
        setAvatarUrl(null);
        setLoading(false);
      }
    });
    return () => { mounted = false; listener.subscription.unsubscribe(); };
  }, [loadProfile]);

  const refreshProfile = useCallback(async () => {
    if (user) await loadProfile(user.id);
  }, [loadProfile, user]);

  const signOut = useCallback(async (everywhere = false) => {
    await supabase.auth.signOut(everywhere ? { scope: "global" } : undefined);
    setUser(null);
    setProfile(null);
    setIsAdmin(false);
    setAvatarUrl(null);
  }, []);

  const value = useMemo(() => ({ user, profile, isAdmin, avatarUrl, loading, accountError, refreshProfile, signOut }), [user, profile, isAdmin, avatarUrl, loading, accountError, refreshProfile, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
