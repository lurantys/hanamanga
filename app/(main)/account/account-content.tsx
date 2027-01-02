"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams, useRouter } from "next/navigation";
import { AniListIcon, MalIcon } from "@/components/BrandIcons";
import { useAuth, getDisplayName } from "@/lib/auth";
import { RouteSkeleton } from "@/components/RouteSkeleton";
import { LoadingIcon } from "@/components/LoadingIcon";
import {
  DEFAULT_READER_SETTINGS,
  getReaderSettings,
  setReaderSettings,
  subscribeReaderSettings,
  type ReaderMode,
  type ReaderDirection,
} from "@/lib/reader-settings";
import { syncNow } from "@/lib/sync";
import { useProviderAvatar } from "@/lib/use-provider-avatar";
import { EmailIcon, GoogleIcon, SignInIcon, SignOutIcon } from "@/components/AuthIcons";
import type { SyncSummary } from "@/lib/provider-sync";
import type { User } from "@supabase/supabase-js";
import { getLibrarySnapshot, subscribeLibrary } from "@/lib/library";
import { getAllProgress, subscribeProgress } from "@/lib/progress";
import {
  getFinishedSnapshot,
  getReadSnapshot,
  subscribeFinished,
  subscribeReadState,
} from "@/lib/read-state";
import { useAnimeUnlocked } from "@/lib/anime/section";
import {
  EMPTY as EMPTY_ANIME,
  getAllWatched,
  getFinished,
  getLibrary as getAnimeLibrary,
  getProgressList,
  isWatched,
  subscribe as subscribeAnime,
  watchStatusOf,
  type WatchedLists,
} from "@/lib/anime/storage";

type IntegrationStatus = "idle" | "checking" | "connected" | "not_configured";

type IntegrationState = {
  status: IntegrationStatus;
  syncedAt: string | null;
};

type ProviderId = "anilist" | "mal";

const PROVIDERS: {
  provider: ProviderId;
  name: string;
  href: string;
  tileClass: string;
}[] = [
  {
    provider: "anilist",
    name: "AniList",
    href: "/api/integrations/anilist",
    tileClass: "bg-zinc-800",
  },
  {
    provider: "mal",
    name: "MyAnimeList",
    href: "/api/integrations/mal",
    tileClass: "bg-zinc-800",
  },
];

function useIntegrationStatus(
  provider: string,
  refreshKey: number,
  preview: boolean,
): IntegrationState {
  const [state, setState] = useState<IntegrationState>({
    status: "checking",
    syncedAt: null,
  });

  useEffect(() => {
    if (preview) return;
    let cancelled = false;
    void fetch(`/api/integrations/${provider}/status`)
      .then(async (res) => {
        if (cancelled) return;
        const json = (await res.json().catch(() => null)) as {
          connected?: boolean;
          configured?: boolean;
          syncedAt?: string | null;
        } | null;
        const syncedAt = json?.syncedAt ?? null;
        if (json?.connected) setState({ status: "connected", syncedAt });
        else if (json?.configured === false)
          setState({ status: "not_configured", syncedAt: null });
        else setState({ status: "idle", syncedAt: null });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "idle", syncedAt: null });
      });
    return () => {
      cancelled = true;
    };
  }, [provider, refreshKey, preview]);

  return preview ? { status: "idle", syncedAt: null } : state;
}

/** The service no longer accepts the saved login; only signing in there again fixes it. */
const loginRejected = (error?: string) => /invalid token|\b401\b/i.test(error ?? "");

function timeAgo(iso: string, now = Date.now()): string {
  const diff = now - new Date(iso).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function ProviderLogo({
  provider,
  className = "h-6 w-6",
}: {
  provider: ProviderId;
  className?: string;
}) {
  return provider === "anilist" ? (
    <AniListIcon className={className} />
  ) : (
    <MalIcon className={className} />
  );
}

function CheckIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function SyncIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

const banners = [
  { src: "/images/account-glance.png", position: "object-right" },
  { src: "/images/account-fingers.png", position: "object-right" },
  { src: "/images/account-embrace.png", position: "object-right" },
  { src: "/images/account-stroll.png", position: "object-center" },
  { src: "/images/account-teammates.png", position: "object-right" },
  { src: "/images/account-seated.png", position: "object-right" },
  { src: "/images/account-childhood.png", position: "object-center" },
];

function AccountBanner() {
  const [banner] = useState(() => banners[Math.floor(Math.random() * banners.length)]);
  return <Image src={banner.src} alt="" fill unoptimized className={`bg-white object-contain ${banner.position}`} />;
}

const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export default function AccountContent({ localPreview = false }: { localPreview?: boolean } = {}) {
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  const auth = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const previewMode = localPreview || searchParams.get("preview") === "1";
  const previewUser = {
    id: "hana-local-preview",
    email: "reader@hana.local",
    created_at: "2025-06-01T00:00:00Z",
    email_confirmed_at: "2025-06-01T00:00:00Z",
    user_metadata: { display_name: "Hana Reader" },
    identities: [{ provider: "email" }, { provider: "google" }]
  } as unknown as User;
  const user = previewMode ? previewUser : auth.user;
  const loading = previewMode ? false : auth.loading;
  const signOut = previewMode ? async () => {} : auth.signOut;
  const updateDisplayName = previewMode
    ? async () => ({ error: "Preview mode: profile changes are disabled." })
    : auth.updateDisplayName;
  const avatar = useProviderAvatar(previewMode ? null : user?.id ?? null);
  const importOk = previewMode ? null : searchParams.get("import");
  const error = searchParams.get("error");
  const importCount = searchParams.get("count");

  const [refreshKey, setRefreshKey] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const anilist = useIntegrationStatus("anilist", refreshKey, previewMode);
  const mal = useIntegrationStatus("mal", refreshKey, previewMode);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<string | null>(null);
  const [lastSummary, setLastSummary] = useState<SyncSummary | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [editingName, setEditingName] = useState(false);
  const [nameValue, setNameValue] = useState("");
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [localStats, setLibraryStats] = useState({ total: 0, reading: 0, finished: 0, chapters: 0 });

  const animeUnlocked = useAnimeUnlocked();
  const watchStats = useAnimeStats();
  const animeStats = localPreview ? { total: 76, watching: 6, finished: 38, episodes: 924 } : watchStats;
  const libraryStats = localPreview ? { total: 128, reading: 14, finished: 57, chapters: 1842 } : localStats;
  const displayName = getDisplayName(user);
  const readerSettings = useSyncExternalStore(
    subscribeReaderSettings,
    getReaderSettings,
    () => DEFAULT_READER_SETTINGS,
  );
  const memberSince = user?.created_at && Number.isFinite(Date.parse(user.created_at))
    ? new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "Africa/Casablanca" }).format(new Date(user.created_at))
    : "Not available";
  const signInMethods = [...new Set(user?.identities?.map(({ provider }) => provider) ?? [])];

  useEffect(() => {
    const updateStats = () => {
      const library = getLibrarySnapshot();
      const entries = Object.values(library);
      const finishedIds = new Set([
        ...Object.keys(getFinishedSnapshot()),
        ...entries
          .filter(({ status }) => status === "read")
          .map(({ manga }) => manga.id),
      ]);
      const readingIds = new Set([
        ...entries
          .filter(({ status, manga }) =>
            status === "reading" && !finishedIds.has(manga.id),
          )
          .map(({ manga }) => manga.id),
        ...Object.values(getAllProgress())
          .filter(({ mangaId }) =>
            !finishedIds.has(mangaId) && library[mangaId]?.status !== "read",
          )
          .map(({ mangaId }) => mangaId),
      ]);
      const chapters = Object.values(getReadSnapshot()).reduce(
        (total, manga) => total + Object.keys(manga).length,
        0,
      );
      setLibraryStats({
        total: entries.length,
        reading: readingIds.size,
        finished: finishedIds.size,
        chapters,
      });
    };
    updateStats();
    const unsubscribeLibrary = subscribeLibrary(updateStats);
    const unsubscribeRead = subscribeReadState(updateStats);
    const unsubscribeProgress = subscribeProgress(updateStats);
    const unsubscribeFinished = subscribeFinished(updateStats);
    return () => {
      unsubscribeLibrary();
      unsubscribeRead();
      unsubscribeProgress();
      unsubscribeFinished();
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const importedCount = importCount ? Number.parseInt(importCount, 10) : null;

  useEffect(() => {
    if (!user) return;
    if (importOk === "anilist" || importOk === "mal") {
      void syncNow()
        .then((summary) => setLastSummary(summary))
        .catch(() => {});
    }
  }, [importOk, user]);

  const handleSync = useCallback(async () => {
    setSyncing(true);
    setSyncResult(null);
    try {
      const result = await syncNow();
      setLastSummary(result);
      const providers = result?.providers ?? [];
      const errors = providers.filter((p) => p.error);
      const unmatched = providers
        .filter((p) => p.unmatched)
        .map((p) => `${p.provider}: ${p.unmatched}`);
      if (errors.length) {
        const anilistError = providers.find(
          (p) => p.provider === "anilist" && p.error,
        )?.error;
        const rejected = errors.filter((p) => loginRejected(p.error)).map((p) => (p.provider === "mal" ? "MyAnimeList" : "AniList"));
        const isDown = anilistError
          ? /temporarily disabled|severe stability issues/i.test(anilistError)
          : false;
        setSyncResult(
          isDown
            ? "AniList is temporarily down due to stability issues. Your local library is safe — sync will work again once AniList is back."
            : rejected.length === errors.length
            ? `Synced, but your ${rejected.join(" and ")} login has expired. Reconnect under Connected lists.`
            : `Synced, but ${errors
                .map((p) =>
                  `${p.provider === "mal" ? "MAL" : "AniList"} failed: ${p.error}`,
                )
                .join(", ")}.`,
        );
      } else if (unmatched.length) {
        setSyncResult(
          `Synced. ${unmatched.join(
            "; ",
          )} titles on your list have no AniList match and were skipped.`,
        );
      } else {
        setSyncResult(
          "Library, progress, and connected lists synced.",
        );
      }
      setRefreshKey((key) => key + 1);
      setLastSyncedAt(new Date().toISOString());
    } catch {
      setSyncResult("Sync failed — try again.");
    } finally {
      setSyncing(false);
    }
  }, [setSyncing, setSyncResult, setLastSummary, setRefreshKey, setLastSyncedAt]);

  if (loading) return <RouteSkeleton kind="account" />;

  if (!user) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-zinc-950 px-6 pb-24 pt-32 text-center">
        <h1 className="text-2xl font-extrabold tracking-tight text-white">
          Not signed in
        </h1>
        <p className="max-w-sm text-sm text-zinc-400">
          Sign in to sync your library across devices and import from other
          services.
        </p>
        <Link
          href="/login"
          className="mt-2 inline-flex items-center justify-center gap-2 rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-white/80"
        >
          <SignInIcon className="h-4 w-4" />
          Sign in
        </Link>
      </main>
    );
  }

  const syncBadge = lastSyncedAt ? `Synced ${timeAgo(lastSyncedAt, now)}` : "Auto-sync on";
  const providerLabel = (provider: string) => (provider === "anilist" ? "AniList" : "MyAnimeList");

  return (
    <main className="min-h-screen bg-[#09090b] pb-24">
      <div className="mx-auto max-w-6xl px-4 pt-header sm:px-6 lg:px-8">
        <header className="relative isolate overflow-hidden rounded-2xl bg-zinc-900 ring-1 ring-inset ring-white/10">
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-white"
          >
            <div className="absolute inset-x-0 top-0 h-40 sm:inset-y-0 sm:left-[22%] sm:h-auto">
              {hydrated && <AccountBanner />}
            </div>
            <div className="absolute inset-0 bg-gradient-to-r from-red-600 via-red-500/40 to-transparent mix-blend-multiply" />
            <div className="absolute inset-0 bg-[linear-gradient(180deg,transparent_0px,#101012_160px)] sm:bg-[linear-gradient(90deg,#101012_2%,rgba(16,16,18,.88)_32%,transparent_80%),linear-gradient(0deg,rgba(0,0,0,.8),transparent_65%)]" />
          </div>

          <div className="relative flex min-h-64 flex-col justify-end gap-5 p-5 pt-32 sm:flex-row sm:items-end sm:justify-between sm:p-8">
            <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-5">
              <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-zinc-900 text-2xl font-bold text-zinc-200 shadow-2xl shadow-black/60 ring-4 ring-[#09090b] sm:h-28 sm:w-28">
                {avatar?.url ? (
                  <Image
                    src={avatar.url}
                    alt={displayName ?? "Account"}
                    width={112}
                    height={112}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-red-500/30 to-zinc-900">
                    {(displayName ?? user.email ?? "U").charAt(0).toUpperCase()}
                  </span>
                )}
              </span>
              <div className="min-w-0 flex-1 pb-1">
                <div className="flex items-center gap-1.5">
                  <h1 className="truncate text-2xl font-extrabold tracking-tight text-white drop-shadow-lg sm:text-4xl lg:text-5xl">
                    {displayName ?? "Account"}
                  </h1>
                  <button
                    type="button"
                    onClick={() => {
                      setNameValue(displayName ?? "");
                      setEditingName(true);
                      setNameError(null);
                    }}
                    aria-label="Edit display name"
                    className="shrink-0 rounded-md bg-black/40 p-1.5 text-zinc-300 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
                      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                    </svg>
                  </button>
                </div>
                {editingName ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setNameSaving(true);
                      setNameError(null);
                      void updateDisplayName(nameValue).then(({ error }) => {
                        setNameSaving(false);
                        if (error) {
                          setNameError(error);
                        } else {
                          setEditingName(false);
                        }
                      });
                    }}
                    className="mt-2 flex flex-wrap items-center gap-2"
                  >
                    <input
                      autoFocus
                      aria-label="Display name"
                      maxLength={80}
                      value={nameValue}
                      onChange={(e) => setNameValue(e.target.value)}
                      className="min-w-0 w-full max-w-xs rounded-lg border border-white/10 bg-zinc-900/60 px-2.5 py-1.5 text-[16px] text-zinc-100 outline-none transition-colors duration-200 placeholder:text-zinc-500 hover:border-white/25 focus:border-red-400/50 sm:text-sm"
                      placeholder="Display name"
                    />
                    <button
                      type="submit"
                      disabled={nameSaving}
                      className="text-xs font-semibold text-red-400 transition-colors duration-200 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    >
                      {nameSaving ? "Saving…" : "Save"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingName(false);
                        setNameError(null);
                      }}
                      className="text-xs font-semibold text-zinc-500 hover:text-zinc-300"
                    >
                      Cancel
                    </button>
                    {nameError && <span className="text-xs text-red-400">{nameError}</span>}
                  </form>
                ) : (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <span className={badge}>Member since {memberSince}</span>
                    {user.email_confirmed_at && (
                      <span className={badge}>
                        <CheckIcon className="h-3 w-3 text-emerald-400" />
                        Verified
                      </span>
                    )}
                    <span className={badge}>
                      <span className="relative flex h-1.5 w-1.5">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden" />
                        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      </span>
                      {syncBadge}
                    </span>
                  </div>
                )}
              </div>
            </div>
            <button
              onClick={previewMode ? () => setSyncResult("Cloud sync is disabled in preview mode.") : handleSync}
              disabled={syncing}
              className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-full bg-white px-4 py-2 text-sm font-semibold text-zinc-950 shadow-lg shadow-black/40 transition-colors hover:bg-white/85 disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090b] sm:mb-1 sm:self-end"
            >
              {syncing ? <LoadingIcon className="h-4 w-4" /> : <SyncIcon className="h-3.5 w-3.5" />}
              {syncing ? "Syncing…" : "Sync now"}
            </button>
          </div>
        </header>

        {syncResult && (
          <div aria-live="polite" className={`${card} mt-6 px-5 py-4`}>
            {lastSummary && lastSummary.providers.length > 0 && (
              <div className="mb-2.5 flex flex-wrap gap-2">
                {lastSummary.providers.map((provider) => (
                  <span
                    key={provider.provider}
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${
                      provider.error
                        ? "bg-red-500/10 text-red-300 ring-red-500/25"
                        : "bg-emerald-500/10 text-emerald-300 ring-emerald-500/20"
                    }`}
                  >
                    <CheckIcon className={`h-3 w-3 ${provider.error ? "rotate-45" : ""}`} />
                    {providerLabel(provider.provider)} {provider.error ? "failed" : "synced"}
                  </span>
                ))}
              </div>
            )}
            <p className={`text-sm ${syncResult.startsWith("Synced,") ? "text-red-300" : "text-zinc-300"}`}>
              {syncResult}
            </p>
          </div>
        )}

        {importOk && error ? (
          <p className="mt-6 rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300 ring-1 ring-inset ring-red-500/25">
            {error === "api_error_403" || error === "api_error_500"
              ? "The provider API is currently unavailable — try again later."
              : `Could not import your ${importOk === "anilist" ? "AniList" : "MyAnimeList"} list. Please try again.`}
          </p>
        ) : importOk ? (
          <p className={`${card} mt-6 px-4 py-3 text-sm text-zinc-100`}>
            {importedCount !== null && importedCount > 0
              ? `Imported ${importedCount} title${importedCount === 1 ? "" : "s"} from your ${
                  importOk === "anilist" ? "AniList" : "MyAnimeList"
                } list — check your library.`
              : `Your ${importOk === "anilist" ? "AniList" : "MyAnimeList"} list was empty.`}
          </p>
        ) : null}
        {error && !importOk && (
          <p className="mt-6 rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300 ring-1 ring-inset ring-red-500/25">
            {error === "mal_state_failed" || error === "anilist_state_failed"
              ? "The connection request expired or was interrupted — please try again."
              : error === "mal_token_failed" || error === "anilist_token_failed"
                ? "The service could not connect to Hana. Please try again later."
                : error === "sign_in_required"
                  ? "Please sign in first, then connect the service."
                  : `Something went wrong connecting that service (${error}). Please try again.`}
          </p>
        )}

        <StatsSection
          id="reading-stats-heading"
          title="Reading stats"
          info="Reading and completion counts include titles outside your saved library."
          libraryHref="/library"
          stats={[
            { value: libraryStats.total, label: "Titles saved", icon: "bookmark", filter: "saved" },
            { value: libraryStats.reading, label: "Currently reading", icon: "book", filter: "reading" },
            { value: libraryStats.finished, label: "Completed", icon: "check", filter: "finished" },
            { value: libraryStats.chapters, label: "Chapters read", icon: "pages", filter: "chapters" },
          ]}
        />
        {(animeUnlocked || localPreview) && (
          <StatsSection
            id="watching-stats-heading"
            title="Watching stats"
            info="Anime and movies. Watching and completion counts include titles outside your saved library."
            libraryHref="/anime/library"
            stats={[
              { value: animeStats.total, label: "Titles saved", icon: "bookmark", filter: "saved" },
              { value: animeStats.watching, label: "Currently watching", icon: "play", filter: "watching" },
              { value: animeStats.finished, label: "Completed", icon: "check", filter: "finished" },
              { value: animeStats.episodes, label: "Episodes watched", icon: "episodes", filter: "episodes" },
            ]}
          />
        )}

        <div className="mt-10 grid gap-4 lg:grid-cols-2 lg:gap-5">
          <section className={`${card} min-w-0 p-5 sm:p-6`} aria-labelledby="account-details-heading">
            <h2 id="account-details-heading" className="text-lg font-bold tracking-tight text-white">Account details</h2>
            <p className="mt-1 text-sm text-zinc-400">Your profile and sign-in information.</p>
            <dl className="mt-5 divide-y divide-white/[0.06]">
              {[
                ["Email", user.email ?? "Not available"],
                ["Email status", user.email_confirmed_at ? "Verified" : "Not verified"],
                ["Member since", memberSince],
                ["Sign-in method", signInMethods.join(", ") || "Not available"],
                ["Profile picture", avatar?.provider === "anilist" ? "From AniList" : avatar?.provider === "mal" ? "From MyAnimeList" : "Hana initial"],
              ].map(([label, value]) => (
                <div key={label} className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-sm">
                  <dt className="text-zinc-500">{label}</dt>
                  <dd className="min-w-0 break-all text-zinc-200">
                    {label === "Email status" ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${
                          user.email_confirmed_at
                            ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/20"
                            : "bg-amber-500/10 text-amber-300 ring-amber-500/20"
                        }`}
                      >
                        {user.email_confirmed_at && <CheckIcon className="h-3 w-3" />}
                        {value}
                      </span>
                    ) : label === "Sign-in method" && signInMethods.length ? (
                      <span className="flex flex-wrap items-center gap-2">
                        {signInMethods.map((provider) => {
                          const name = provider === "email" ? "Email" : provider === "google" ? "Google" : provider;
                          return provider === "email" || provider === "google" ? (
                            <span key={provider} role="img" aria-label={name} title={name} className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.05] text-zinc-300 ring-1 ring-inset ring-white/[0.08]">
                              {provider === "google" ? <GoogleIcon className="h-4 w-4" /> : <EmailIcon className="h-4 w-4" />}
                            </span>
                          ) : <span key={provider}>{name}</span>;
                        })}
                      </span>
                    ) : value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section className={`${card} flex min-w-0 flex-col p-5 sm:p-6`} aria-labelledby="connected-lists-heading">
            <h2 id="connected-lists-heading" className="text-lg font-bold tracking-tight text-white">Connected lists</h2>
            <p className="mt-1 text-sm text-zinc-400">Two-way sync with AniList and MyAnimeList.</p>
            <div inert={previewMode} className="mt-5 space-y-3">
              {PROVIDERS.map((config) => (
                <IntegrationRow
                  key={config.provider}
                  {...config}
                  description={`Sync your ${animeUnlocked || localPreview ? "manga and anime lists" : "manga list"} both ways.`}
                  state={config.provider === "anilist" ? anilist : mal}
                  rejected={loginRejected(lastSummary?.providers.find((p) => p.provider === config.provider)?.error)}
                  now={now}
                />
              ))}
            </div>
            <p className="mt-auto flex items-start gap-2 pt-5 text-xs leading-relaxed text-zinc-500">
              <SyncIcon className="mt-0.5 h-3 w-3 shrink-0" />
              Lists sync whenever you sync Hana, so progress stays the same everywhere.
            </p>
          </section>
        </div>

        <section className={`${card} mt-5 p-5 sm:p-6`} aria-labelledby="reader-preferences-heading">
          <h2 id="reader-preferences-heading" className="text-lg font-bold tracking-tight text-white">Reader preferences</h2>
          <p className="mt-1 text-sm text-zinc-400">Choose how you like to read. Changes save automatically.</p>
          <div className="mt-6 grid gap-6 lg:grid-cols-[3fr_2fr]">
            <SegmentedControl
              label="Reading mode"
              name="reader-mode"
              value={readerSettings.mode}
              onChange={(value) => setReaderSettings({ mode: value as ReaderMode })}
              options={[
                { key: "webtoon", label: "Webtoon", icon: <ModeIcon mode="webtoon" /> },
                { key: "paged", label: "Single page", icon: <ModeIcon mode="paged" /> },
                { key: "twopage", label: "Two-page", icon: <ModeIcon mode="twopage" /> },
              ]}
            />
            <SegmentedControl
              label="Reading direction"
              name="reader-direction"
              value={readerSettings.direction}
              onChange={(value) => setReaderSettings({ direction: value as ReaderDirection })}
              options={[
                { key: "ltr", label: "Left to right", icon: <DirectionIcon direction="ltr" /> },
                { key: "rtl", label: "Right to left", icon: <DirectionIcon direction="rtl" /> },
              ]}
            />
          </div>
          <div className="mt-6 flex items-center justify-between gap-4 border-t border-white/[0.06] pt-5">
            <div>
              <p id="auto-advance-label" className="text-sm font-medium text-zinc-200">Open the next chapter automatically</p>
              <p className="mt-0.5 text-xs text-zinc-500">Continue reading when you reach the last page.</p>
            </div>
            <Toggle
              labelledBy="auto-advance-label"
              checked={readerSettings.autoAdvance}
              onChange={(checked) => setReaderSettings({ autoAdvance: checked })}
            />
          </div>
          <p className="mt-5 text-xs leading-relaxed text-zinc-500">
            Two-page spreads use single pages on phones. Zoom, brightness, page fit, and more are available in the reader settings.
          </p>
        </section>

        <div className="mt-12 flex flex-col items-center gap-2 text-center">
          <button
            type="button"
            onClick={() => {
              void signOut().then(() => {
                router.push("/");
                router.refresh();
              });
            }}
            className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-zinc-400 transition-colors hover:bg-red-500/10 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <SignOutIcon className="h-4 w-4" />
            Sign out
          </button>
          <p className="text-xs text-zinc-600">Signing out keeps data already synced to your Hana account.</p>
        </div>
      </div>
    </main>
  );
}

const NO_EPISODES: WatchedLists = {};

function useAnimeStats() {
  const library = useSyncExternalStore(subscribeAnime, getAnimeLibrary, () => EMPTY_ANIME.library);
  const progress = useSyncExternalStore(subscribeAnime, getProgressList, () => EMPTY_ANIME.progress);
  const finished = useSyncExternalStore(subscribeAnime, getFinished, () => EMPTY_ANIME.finished);
  const watched = useSyncExternalStore(subscribeAnime, getAllWatched, () => NO_EPISODES);
  const started = new Set(progress.map(({ animeKey }) => animeKey));
  const watching = new Set([
    ...library
      .filter((anime) => watchStatusOf(anime, Boolean(finished[anime.key]), started.has(anime.key)) === "watching")
      .map(({ key }) => key),
    ...[...started].filter((key) => !finished[key]),
  ]);
  return {
    total: library.length,
    watching: watching.size,
    finished: Object.keys(finished).length,
    episodes: Object.values(watched).reduce(
      (total, episodes) => total + Object.keys(episodes).filter((episode) => isWatched(episodes, Number(episode))).length,
      0,
    ),
  };
}

function StatsSection({ id, title, info, libraryHref, stats }: {
  id: string;
  title: string;
  info: string;
  libraryHref: string;
  stats: { value: number; label: string; icon: string; filter: string }[];
}) {
  return (
    <section className="mt-10" aria-labelledby={id}>
      <div className="mb-3 flex items-center justify-between gap-3 px-1">
        <h2 id={id} className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-white before:h-5 before:w-1 before:rounded-full before:bg-red-500">
          {title}
          <InfoTip text={info} />
        </h2>
        <Link href={libraryHref} className="rounded text-xs text-zinc-400 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
          Open library <span aria-hidden>↗</span>
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4">
        {stats.map(({ value, label, icon, filter }) => (
          <Link key={label} href={`${libraryHref}?filter=${filter}`} className={`${card} group relative overflow-hidden bg-gradient-to-br from-white/[0.035] to-transparent p-4 transition-colors hover:bg-red-500/10 hover:ring-red-500/40 focus-visible:outline-2 focus-visible:outline-red-500 sm:p-5`}>
            <span className="absolute right-3 top-4 text-red-400 transition-transform group-hover:scale-110 sm:right-5 sm:top-5">
              <StatIcon name={icon} />
            </span>
            <div className="flex flex-col-reverse gap-2">
              <span className="text-xs text-zinc-400">{label}</span>
              <span className="relative w-fit max-w-full break-all pr-6 text-3xl font-extrabold leading-none tracking-tight tabular-nums text-white sm:text-4xl">
                {value.toLocaleString("en")}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

const card = "rounded-2xl bg-[#141416] ring-1 ring-inset ring-white/[0.08]";
const badge =
  "inline-flex items-center gap-1.5 rounded-full bg-black/50 px-2.5 py-1 text-xs text-zinc-300 ring-1 ring-inset ring-white/[0.08] backdrop-blur";

function InfoTip({ text }: { text: string }) {
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-label={text}
        className="rounded-full text-zinc-500 transition-colors hover:text-zinc-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden>
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
      </button>
      <span
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-full z-20 mt-2 w-60 -translate-x-1/2 rounded-lg bg-zinc-800 px-3 py-2 text-[11px] font-normal leading-relaxed text-zinc-300 opacity-0 shadow-xl ring-1 ring-white/10 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}

function StatIcon({ name }: { name: string }) {
  const paths: Record<string, React.ReactNode> = {
    bookmark: <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />,
    book: (
      <>
        <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
        <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
      </>
    ),
    check: (
      <>
        <circle cx="12" cy="12" r="10" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
    play: <path d="M7 4.5v15l12-7.5z" />,
    episodes: (
      <>
        <rect x="2" y="7" width="20" height="14" rx="2" />
        <path d="m8 2 4 5 4-5" />
      </>
    ),
    pages: (
      <>
        <rect x="8" y="2" width="13" height="16" rx="2" />
        <path d="M16 22H5a2 2 0 0 1-2-2V7" />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
      {paths[name]}
    </svg>
  );
}

function ModeIcon({ mode }: { mode: "webtoon" | "paged" | "twopage" }) {
  return (
    <svg viewBox="0 0 32 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-8" aria-hidden>
      {mode === "webtoon" ? (
        <>
          <rect x="11" y="1.5" width="10" height="21" rx="1.5" />
          <path d="M11 9h10M11 16h10" />
          <path d="m26 10 2 2 2-2M28 6v6" />
        </>
      ) : mode === "paged" ? (
        <rect x="10" y="2" width="12" height="20" rx="1.5" />
      ) : (
        <>
          <rect x="4" y="2" width="12" height="20" rx="1.5" />
          <rect x="16" y="2" width="12" height="20" rx="1.5" />
        </>
      )}
    </svg>
  );
}

function DirectionIcon({ direction }: { direction: "ltr" | "rtl" }) {
  return (
    <svg viewBox="0 0 32 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-8" aria-hidden>
      <rect x="4" y="3" width="24" height="18" rx="1.5" opacity="0.45" />
      {direction === "ltr" ? <path d="M9 12h14m-4-4 4 4-4 4" /> : <path d="M23 12H9m4-4-4 4 4 4" />}
    </svg>
  );
}

function SegmentedControl({
  label,
  name,
  value,
  onChange,
  options,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  options: { key: string; label: string; icon: React.ReactNode }[];
}) {
  return (
    <fieldset>
      <legend className="mb-2.5 text-sm font-medium text-zinc-200">{label}</legend>
      <div
        className="grid gap-1 rounded-xl bg-black/30 p-1 ring-1 ring-inset ring-white/[0.06]"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map((option) => (
          <label key={option.key} className="cursor-pointer">
            <input
              type="radio"
              name={name}
              value={option.key}
              checked={value === option.key}
              onChange={() => onChange(option.key)}
              className="peer sr-only"
            />
            <span className="flex flex-col items-center gap-1.5 rounded-lg px-2 py-3 text-center text-xs font-medium text-zinc-500 transition-colors duration-150 hover:text-zinc-200 peer-checked:bg-white/[0.08] peer-checked:text-white peer-checked:shadow-sm peer-checked:ring-1 peer-checked:ring-inset peer-checked:ring-white/10 peer-checked:[&>svg]:text-red-400 peer-focus-visible:ring-2 peer-focus-visible:ring-red-500">
              {option.icon}
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Toggle({
  checked,
  onChange,
  labelledBy,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  labelledBy: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090b] ${
        checked ? "bg-red-500" : "bg-zinc-700"
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${
          checked ? "translate-x-[22px]" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

function IntegrationRow({
  provider,
  name,
  description,
  href,
  tileClass,
  state,
  rejected,
  now,
}: {
  provider: ProviderId;
  name: string;
  description: string;
  href: string;
  tileClass: string;
  state: IntegrationState;
  rejected: boolean;
  now: number;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.02] p-3.5 ring-1 ring-inset ring-white/[0.05]">
      <div className="flex min-w-0 items-center gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tileClass} text-white ring-1 ring-inset ring-white/10`}>
          <ProviderLogo provider={provider} className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white">{name}</p>
          <p className="truncate text-xs text-zinc-400">
            {state.status === "connected" && state.syncedAt
              ? `Synced ${timeAgo(state.syncedAt, now)}`
              : description}
          </p>
          {state.status === "not_configured" && (
            <p className="mt-0.5 text-xs text-amber-400">Currently unavailable.</p>
          )}
        </div>
      </div>

      {state.status === "checking" ? (
        <LoadingIcon className="h-8 w-8 shrink-0" />
      ) : state.status === "connected" && !rejected ? (
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 ring-1 ring-inset ring-emerald-500/20">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          Connected
        </span>
      ) : state.status === "not_configured" ? (
        <span className="shrink-0 rounded-full bg-white/[0.04] px-2.5 py-1 text-xs text-zinc-500 ring-1 ring-inset ring-white/[0.06]">
          Unavailable
        </span>
      ) : (
        <a
          href={href}
          className="inline-flex shrink-0 items-center justify-center rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
        >
          {rejected ? "Reconnect" : "Connect"}
        </a>
      )}
    </div>
  );
}
