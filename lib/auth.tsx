"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ACCOUNT_MAINTENANCE, ACCOUNT_UNAVAILABLE_MESSAGE } from "@/lib/account-status";
import type { Session, User, AuthChangeEvent } from "@supabase/supabase-js";
import {
  getCurrentUserId,
  handleAuthStateChange,
  pushAll,
} from "@/lib/sync";
import { forgetAnimeAccount } from "@/lib/anime/sync";
import { invalidateLibrary, LIBRARY_EVENT } from "@/lib/library";
import {
  invalidateProgressCache,
  invalidateContinueHero,
  PROGRESS_EVENT,
  CONTINUE_HERO_EVENT,
} from "@/lib/progress";
import { invalidateReadState, READ_EVENT } from "@/lib/read-state";
import { invalidateReaderSettings, READER_SETTINGS_EVENT } from "@/lib/reader-settings";
import { invalidateScanlatorPreference, SCANLATOR_PREFERENCE_EVENT } from "@/lib/scanlator-preference";

function clearLocalData(): void {
  if (typeof window === "undefined") return;
  for (let i = window.localStorage.length - 1; i >= 0; i--) {
    const key = window.localStorage.key(i);
    if (key?.startsWith("hana:")) window.localStorage.removeItem(key);
  }
  invalidateLibrary();
  invalidateProgressCache();
  invalidateContinueHero();
  invalidateReadState();
  invalidateReaderSettings();
  invalidateScanlatorPreference();
  // Notify subscribers so the UI drops the signed-out user's data immediately.
  window.dispatchEvent(new CustomEvent(LIBRARY_EVENT));
  window.dispatchEvent(new CustomEvent(PROGRESS_EVENT));
  window.dispatchEvent(new CustomEvent(CONTINUE_HERO_EVENT));
  window.dispatchEvent(new CustomEvent(READ_EVENT));
  window.dispatchEvent(new CustomEvent(READER_SETTINGS_EVENT));
  window.dispatchEvent(new CustomEvent(SCANLATOR_PREFERENCE_EVENT));
}

export function getDisplayName(user: User | null): string | null {
  if (!user) return null;
  const meta = user.user_metadata ?? {};
  return (meta.display_name as string) || (meta.full_name as string) || null;
}

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  dataReady: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (
    email: string,
    password: string,
    displayName?: string,
  ) => Promise<{ error: string | null }>;
  signInWithGoogle: (next?: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  updateDisplayName: (name: string) => Promise<{ error: string | null }>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  if (ACCOUNT_MAINTENANCE) {
    const unavailable = async () => ({ error: ACCOUNT_UNAVAILABLE_MESSAGE });
    return (
      <AuthContext.Provider value={{
        session: null,
        user: null,
        loading: false,
        dataReady: true,
        signIn: unavailable,
        signUp: unavailable,
        signInWithGoogle: unavailable,
        updateDisplayName: unavailable,
        signOut: async () => {},
      }}>
        {children}
      </AuthContext.Provider>
    );
  }
  return <ActiveAuthProvider>{children}</ActiveAuthProvider>;
}

function ActiveAuthProvider({ children }: { children: React.ReactNode }) {
  const supabase = createClient();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [readyFor, setReadyFor] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let disposed = false;

    void supabase.auth
      .getSession()
      .then(({ data }: { data: { session: Session | null } }) => {
        if (disposed) return;
        setSession(data.session);
        setLoading(false);
      })
      // Backend unreachable/misconfigured: stay signed-out instead of an
      // unhandled rejection.
      .catch(() => {
        if (disposed) return;
        setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (_event: AuthChangeEvent, currentSession: Session | null) => {
        if (disposed) return;
        setSession(currentSession);
        setLoading(false);
      },
    );

    return () => {
      disposed = true;
      subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    if (loading) return;
    let active = true;
    const userId = session?.user?.id ?? null;
    void handleAuthStateChange(userId).catch(() => {}).finally(() => {
      if (active) setReadyFor(userId);
    });
    return () => { active = false; };
  }, [loading, session?.user?.id]);

  const value: AuthContextValue = {
    session,
    user: session?.user ?? null,
    loading,
    dataReady: !loading && readyFor === (session?.user?.id ?? null),
    signIn: async (email, password) => {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      return { error: error?.message ?? null };
    },
    signUp: async (email, password, displayName) => {
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/login`,
          ...(displayName ? { data: { display_name: displayName } } : {}),
        },
      });
      return { error: error?.message ?? null };
    },
    signInWithGoogle: async (next) => {
      const target = next && next.startsWith("/") && !next.startsWith("//")
        ? next
        : "/";
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(target)}`,
        },
      });
      return { error: error?.message ?? null };
    },
    signOut: async () => {
      // Best-effort: flush any unsynced local changes to the account
      // before sign-out clears the local state.
      const userId = getCurrentUserId();
      if (userId) await pushAll(userId).catch(() => {});
      await supabase.auth.signOut();
      if (userId) await forgetAnimeAccount(userId);
      clearLocalData();
    },
    updateDisplayName: async (name) => {
      const { error } = await supabase.auth.updateUser({
        data: { display_name: name },
      });
      return { error: error?.message ?? null };
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
