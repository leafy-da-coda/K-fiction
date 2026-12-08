import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

export type KficsUser = User & { name?: string | null };

type UseAuthOptions = { redirectOnUnauthenticated?: boolean; redirectPath?: string };

function withDisplayName(user: User | null): KficsUser | null {
  if (!user) return null;
  const metadataName = user.user_metadata?.display_name;
  return Object.assign(user, { name: typeof metadataName === "string" && metadataName.trim()
    ? metadataName.trim()
    : user.email?.split("@")[0] ?? "Reader" });
}

export function useAuth(_options?: UseAuthOptions) {
  const [user, setUser] = useState<KficsUser | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    let alive = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (alive) { setUser(withDisplayName(session?.user ?? null)); setLoading(false); }
    });
    supabase.auth.getSession().then(({ data, error }) => {
      if (!alive) return;
      if (error) console.warn("Could not restore K-fics session:", error.message);
      setUser(withDisplayName(data.session?.user ?? null));
      setLoading(false);
    });
    return () => { alive = false; subscription.unsubscribe(); };
  }, []);

  const logout = async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    setUser(null);
  };

  return { user, loading, error: null, isAuthenticated: Boolean(user), refresh: async () => {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    setUser(withDisplayName(data.session?.user ?? null));
    return data.session?.user ?? null;
  }, logout };
}
