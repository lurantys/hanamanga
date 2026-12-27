"use client";

import { Segments } from "@/components/Segments";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  getProgress,
  PROGRESS_EVENT,
  saveContinueHero,
  saveProgress,
} from "@/lib/progress";
import {
  DEFAULT_READER_SETTINGS,
  getReaderSettings,
  setReaderSettings,
  subscribeReaderSettings,
  type ReaderMode,
  type ReaderSettings,
  type WebtoonLayout,
} from "@/lib/reader-settings";
import {
  markChapterRead,
  markFinishedIfLastChapter,
  useReadChapters,
} from "@/lib/read-state";
import {
  estimateChapterSeconds,
  formatEtaLeft,
  recordReadingTime,
  useSecPerPage,
} from "@/lib/eta";
import type { ReaderProps } from "@/lib/reader-data";
import { useDialogFocus } from "@/lib/use-dialog-focus";
import { pageLoadOrder } from "@/lib/page-load-order";
import { isPageImageReady, warmPageImage } from "@/lib/page-image-cache";
import { focusRing, popoverSurface } from "@/lib/ui";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronDownIcon,
  CheckIcon,
  CloseIcon,
} from "./icons";

function HomeIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M9 22V12h6v10" />
    </svg>
  );
}

function BookOpenIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
    </svg>
  );
}

function ZoomInIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
      <path d="M11 8v6" />
      <path d="M8 11h6" />
    </svg>
  );
}

function ZoomOutIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
      <path d="M8 11h6" />
    </svg>
  );
}

function FullscreenIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M8 3H5a2 2 0 0 0-2 2v3" />
      <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
      <path d="M3 16v3a2 2 0 0 0 2 2h3" />
      <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
    </svg>
  );
}

function MinimizeIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M8 3v3a2 2 0 0 1-2 2H3" />
      <path d="M21 8h-3a2 2 0 0 1-2-2V3" />
      <path d="M3 16h3a2 2 0 0 1 2 2v3" />
      <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
    </svg>
  );
}

function ScrollIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M4 6h16M4 12h16M4 18h16" />
    </svg>
  );
}

function PagedIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M9 8h6M9 12h6" />
    </svg>
  );
}

function SettingsIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

const controlButton =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-zinc-900/70 px-3.5 py-2 text-sm font-semibold text-zinc-200 shadow-[0_8px_24px_rgba(0,0,0,0.35)] transition duration-200 active:scale-[0.97] hover:bg-zinc-800/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70";

const iconButton =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-zinc-900/70 text-zinc-200 shadow-[0_8px_24px_rgba(0,0,0,0.35)] transition duration-200 active:scale-[0.97] hover:bg-zinc-800/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70";

const railButton =
  "inline-flex h-11 w-11 items-center justify-center rounded-full text-zinc-200 transition duration-200 active:scale-[0.97] hover:bg-white/5 hover:text-white disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70";

const mobileRailButton =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-200 transition duration-200 active:scale-[0.97] hover:bg-white/5 hover:text-white disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70";

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
}) {
  return (
    <Segments className="flex rounded-full border border-white/10 bg-zinc-900/60 p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          disabled={option.disabled}
          onClick={() => onChange(option.value)}
          aria-pressed={value === option.value}
          className={`flex-1 rounded-full px-4 py-1.5 text-sm font-medium transition duration-200 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
            value === option.value
              ? ""
              : "text-zinc-300 hover:bg-zinc-800 hover:text-white"
          }`}
        >
          {option.label}
        </button>
      ))}
    </Segments>
  );
}

function Toggle({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 py-1 text-left"
    >
      <span className="text-sm text-zinc-300">{label}</span>
      <span
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 ${
          checked ? "bg-red-500" : "bg-zinc-700"
        }`}
      >
        <span
          className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200"
          style={{ transform: checked ? "translateX(1.375rem)" : "translateX(0.125rem)" }}
        />
      </span>
    </button>
  );
}

function SectionLabel({ children }: { children: string }) {
  return (
    <p className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-zinc-500">
      {children}
    </p>
  );
}

const ATSU_BROKEN_KEY = "hana:atsu-images-broken";
const noopSubscribe = () => () => {};
/** Webtoon page downloads allowed at once (the first two ship in the HTML). */
const WEBTOON_IN_FLIGHT = 3;
/**
 * `router.prefetch` option for a full (not loading-boundary) prefetch. Next
 * types `kind` as its internal PrefetchKind enum, whose FULL value is "full".
 */
const FULL_PREFETCH = { kind: "full" } as unknown as Parameters<
  ReturnType<typeof useRouter>["prefetch"]
>[1];
const ATSU_BROKEN_TTL_MS = 10 * 60 * 1000;

function ReaderImage({
  src,
  alt,
  className,
  style,
  width,
  height,
  priority = "auto",
  deferred = false,
  placeholderClassName = "min-h-[50vh]",
  onFail,
  onSettled,
}: {
  src: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
  width?: number;
  height?: number;
  /** Fetch priority; "high" only for the page the reader is looking at. */
  priority?: "high" | "low" | "auto";
  /** Hold the request until the reader reaches this page (ordered loading). */
  deferred?: boolean;
  placeholderClassName?: string;
  /** Called once a page has failed after its automatic retry. */
  onFail?: () => void;
  /** Called when the page finished loading or failed (frees a queue slot). */
  onSettled?: () => void;
}) {
  // A page decoded ahead of time (or shown before) needs no placeholder, so a
  // page turn swaps straight to it instead of flashing the skeleton.
  const [preDecoded] = useState(() => isPageImageReady(src));
  const [loaded, setLoaded] = useState(preDecoded);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const onFailRef = useRef(onFail);
  const onSettledRef = useRef(onSettled);
  useEffect(() => {
    onFailRef.current = onFail;
    onSettledRef.current = onSettled;
  }, [onFail, onSettled]);

  const retry = () => {
    setAttempt((value) => value + 1);
    setFailed(false);
    setLoaded(false);
  };

  const resolvedSrc =
    attempt > 0
      ? `${src}${src.includes("?") ? "&" : "?"}retry=${attempt}`
      : src;

  const handleError = useCallback(() => {
    // One silent retry absorbs transient CDN/proxy errors.
    if (attempt === 0) {
      setAttempt(1);
      return;
    }
    setFailed(true);
    onSettledRef.current?.();
    onFailRef.current?.();
  }, [attempt]);

  const handleLoad = useCallback(() => {
    setLoaded(true);
    onSettledRef.current?.();
  }, []);

  const imageRef = useCallback((image: HTMLImageElement | null) => {
    // Cached images can finish loading before hydration attaches onLoad.
    if (!deferred && src && image?.complete && image.getAttribute("src") === resolvedSrc) {
      if (image.naturalWidth > 0) handleLoad();
      else handleError();
    }
  }, [src, resolvedSrc, deferred, handleError, handleLoad]);

  const sized = Boolean(width && height);
  return (
    <div className={`relative ${loaded || sized ? "" : placeholderClassName}`}>
      {/* The skeleton sits behind the image instead of hiding it: the page
          paints the moment its bytes decode, even before hydration, with no
          fade-in (the old opacity transition read as a flash on every page). */}
      {!loaded && !failed && (
        <div
          className={`absolute inset-0 ${placeholderClassName} animate-pulse rounded-lg bg-zinc-900`}
          aria-hidden
        />
      )}
      {failed ? (
        <div
          role="alert"
          className={`flex flex-col items-center justify-center gap-3 rounded-lg bg-zinc-900 text-center ${placeholderClassName}`}
        >
          <p className="text-sm font-medium text-zinc-400">
            This page failed to load.
          </p>
          <button
            type="button"
            onClick={retry}
            className="rounded-lg border border-white/10 bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition-colors hover:border-red-400/40 hover:text-white"
          >
            Retry
          </button>
        </div>
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          ref={imageRef}
          src={deferred ? undefined : resolvedSrc}
          alt={alt}
          width={width}
          height={height}
          fetchPriority={priority}
          // Only a pre-decoded page may paint synchronously: sync decoding of
          // freshly downloaded pages blocks frames while scrolling.
          decoding={preDecoded ? "sync" : "async"}
          // Atsu pages use the same-origin proxy; others load directly.
          referrerPolicy="no-referrer"
          onLoad={handleLoad}
          onError={handleError}
          // A src-less <img> would print its alt text over the skeleton.
          className={`relative ${deferred ? "invisible" : ""} ${className ?? ""}`}
          style={style}
        />
      )}
    </div>
  );
}

export function Reader({
  mangaId,
  mangaTitle,
  mangaCoverUrl,
  mangaHref,
  chapterLabel,
  chapterNumber,
  currentChapterId,
  chapters,
  pages,
  prevHref,
  nextHref,
  source,
  triedAlternate = false,
}: ReaderProps & { triedAlternate?: boolean }) {
  const router = useRouter();

  // Atsu pages depend on an image proxy. If it fails in this browser, reload
  // the chapter from the next provider once instead of leaving dead pages.
  const switchedSourceRef = useRef(false);
  const switchToAlternate = useCallback(() => {
    if (source !== "atsu" || triedAlternate || switchedSourceRef.current) return false;
    switchedSourceRef.current = true;
    const url = new URL(window.location.href);
    url.searchParams.set("alt", "1");
    router.replace(`${url.pathname}${url.search}`, { scroll: false });
    return true;
  }, [router, source, triedAlternate]);
  const handlePageFail = useCallback(() => {
    if (!switchToAlternate()) return;
    try {
      sessionStorage.setItem(ATSU_BROKEN_KEY, String(Date.now()));
    } catch {}
  }, [switchToAlternate]);

  // Skip the failed-image round trip on later chapters this session.
  useEffect(() => {
    if (source !== "atsu" || triedAlternate) return;
    try {
      const brokenAt = Number(sessionStorage.getItem(ATSU_BROKEN_KEY));
      if (brokenAt && Date.now() - brokenAt < ATSU_BROKEN_TTL_MS) switchToAlternate();
    } catch {}
  }, [source, triedAlternate, switchToAlternate]);
  const settings = useSyncExternalStore(
    subscribeReaderSettings,
    getReaderSettings,
    () => DEFAULT_READER_SETTINGS,
  );
  const updateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setReaderSettings(patch);
  }, []);

  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentPage, setCurrentPage] = useState(0);
  const [pagedIndex, setPagedIndex] = useState(0);
  const [slideDir, setSlideDir] = useState<1 | -1 | null>(null);
  const [advanceCount, setAdvanceCount] = useState<number | null>(null);
  const [prevChapterForAdvance, setPrevChapterForAdvance] = useState(currentChapterId);
  if (currentChapterId !== prevChapterForAdvance) {
    setPrevChapterForAdvance(currentChapterId);
    if (advanceCount !== null) setAdvanceCount(null);
  }
  const [isFullscreen, setIsFullscreen] = useState(false);
  const fullscreenSupported = useSyncExternalStore(
    () => () => {},
    () =>
      typeof document !== "undefined" &&
      Boolean(
        document.fullscreenEnabled ||
          document.documentElement?.requestFullscreen,
      ),
    () => true,
  );
  const [controlsVisible, setControlsVisible] = useState(true);
  const isMobile = useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia("(max-width: 640px)");
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(max-width: 640px)").matches,
    () => false,
  );
  const [uiHidden, setUiHidden] = useState(false);
  const [preloadUrls, setPreloadUrls] = useState<string[]>([]);
  const readChapters = useReadChapters(mangaId);
  const settingsDialogRef = useDialogFocus<HTMLDivElement>(settingsOpen);
  const initializedChapterRef = useRef<string | null>(null);
  const lastRestoredAtRef = useRef(0);
  // Settings and the mobile query read server snapshots while hydrating
  // (webtoon, desktop). Restoring a paged position then would use the wrong
  // spread step, so wait for the client values.
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );

  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pagedViewportRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const advanceTimerRef = useRef(0);
  const navigatingRef = useRef(false);
  const userActiveRef = useRef(false);
  const nextHrefRef = useRef<string | null | undefined>(nextHref);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastSwipeTimeRef = useRef(0);
  const webtoonTouchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const pendingScrollTargetRef = useRef<number | null>(null);
  const controlsVisibleRef = useRef(true);
  const controlsTimerRef = useRef(0);
  const pagedIndexRef = useRef(pagedIndex);
  const currentPageRef = useRef(currentPage);
  useEffect(() => {
    pagedIndexRef.current = pagedIndex;
  }, [pagedIndex]);
  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

  // --- Live reading pace: learn sec/page from real page turns ---
  const secPerPage = useSecPerPage();
  const lastTurnAtRef = useRef(0);
  const lastPagedRef = useRef(pagedIndex);
  const lastWebtoonAtRef = useRef(0);
  const lastWebtoonPageRef = useRef(currentPage);

  // Reset pace timers on chapter change (restores/jumps aren't real turns).
  useEffect(() => {
    const now = Date.now();
    lastTurnAtRef.current = now;
    lastPagedRef.current = pagedIndex;
    lastWebtoonAtRef.current = now;
    lastWebtoonPageRef.current = currentPage;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentChapterId]);

  // Paged / two-page turns.
  useEffect(() => {
    const now = Date.now();
    const prev = lastPagedRef.current;
    const last = lastTurnAtRef.current;
    lastPagedRef.current = pagedIndex;
    lastTurnAtRef.current = now;
    if (!last) return;
    const moved = Math.abs(pagedIndex - prev);
    if (moved === 0 || moved > 2) return;
    recordReadingTime(moved, (now - last) / 1000);
  }, [pagedIndex]);

  // Webtoon scroll-through pages.
  useEffect(() => {
    const now = Date.now();
    const prev = lastWebtoonPageRef.current;
    const last = lastWebtoonAtRef.current;
    lastWebtoonPageRef.current = currentPage;
    lastWebtoonAtRef.current = now;
    if (!last) return;
    const moved = Math.abs(currentPage - prev);
    if (moved === 0 || moved > 3) return;
    recordReadingTime(moved, (now - last) / 1000);
  }, [currentPage]);

  const mode = settings.mode;
  const isTwoPage = mode === "twopage" && !isMobile;
  const isSinglePage = mode === "paged" || (mode === "twopage" && isMobile);
  const pageStep = isTwoPage ? 2 : 1;
  const [displayZoom, setDisplayZoom] = useState(settings.zoom);
  const previousDisplayZoomRef = useRef(settings.zoom);
  useLayoutEffect(() => {
    const target = settings.zoom;
    const reduceMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion || displayZoom === target) {
      if (displayZoom !== target) {
        const raf = window.requestAnimationFrame(() => setDisplayZoom(target));
        return () => window.cancelAnimationFrame(raf);
      }
      return;
    }
    const from = displayZoom;
    const DURATION = 280;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / DURATION);
      const eased = 1 - Math.pow(1 - t, 3);
      const current = t >= 1 ? target : from + (target - from) * eased;
      setDisplayZoom(current);
      if (t < 1) raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
    // displayZoom intentionally excluded: it updates every frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.zoom, mode]);

  useLayoutEffect(() => {
    if (mode !== "webtoon") {
      previousDisplayZoomRef.current = displayZoom;
      return;
    }
    const previous = previousDisplayZoomRef.current;
    previousDisplayZoomRef.current = displayZoom;
    if (previous === displayZoom) return;
    const el = contentRef.current;
    if (!el) return;
    const scrollY = window.scrollY;
    const contentTop = el.getBoundingClientRect().top + scrollY;
    const viewportCenter = window.innerHeight / 2;
    const ratio = displayZoom / previous;
    const anchoredPosition =
      contentTop + (scrollY + viewportCenter - contentTop) * ratio;
    window.scrollTo(0, Math.max(0, anchoredPosition - viewportCenter));
  }, [displayZoom, mode]);

  const zoomLayoutScale = Math.max(1, settings.zoom, displayZoom);
  const pagedZoomed = mode !== "webtoon" && zoomLayoutScale > 1;

  const spreadRef = useRef<HTMLDivElement>(null);
  const [spreadSize, setSpreadSize] = useState<{ w: number; h: number } | null>(
    null,
  );
  useLayoutEffect(() => {
    const el = spreadRef.current;
    if (!el) {
      setSpreadSize(null);
      return;
    }
    const update = () =>
      setSpreadSize((prev) => {
        const next = { w: el.offsetWidth, h: el.offsetHeight };
        return prev && prev.w === next.w && prev.h === next.h ? prev : next;
      });
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pagedZoomed, pagedIndex, isTwoPage, mode, pages.length]);
  const zoomedSize =
    pagedZoomed && spreadSize
      ? {
          width: Math.max(1, Math.round(spreadSize.w * zoomLayoutScale)),
          height: Math.max(1, Math.round(spreadSize.h * zoomLayoutScale)),
        }
      : undefined;

  useLayoutEffect(() => {
    if (!pagedZoomed) return;
    const el = pagedViewportRef.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2);
    el.scrollTop = Math.max(0, (el.scrollHeight - el.clientHeight) / 2);
  }, [pagedZoomed, pagedIndex, isTwoPage, mode, zoomedSize?.width, zoomedSize?.height]);

  const getPagedIndexFromFraction = useCallback(
    (fraction: number, length: number): number => {
      if (length <= 0) return 0;
      const step = isTwoPage ? 2 : 1;
      const pagesRead = Math.round(fraction * length);
      if (pagesRead >= length) {
        const rem = length % step;
        return rem === 0 ? length - step : length - rem;
      }
      const target = Math.max(0, pagesRead - 1);
      return Math.floor(target / step) * step;
    },
    [isTwoPage],
  );

  // Saves the paged position. Called only from user navigation (page turns,
  // mode switches, opening the next chapter), never from restores, so every
  // turn is written immediately and a restore can never swallow one.
  const savePagedProgress = useCallback(
    (index: number, step: number) => {
      if (pages.length <= 0) return;
      const lastShown = Math.min(index + step - 1, pages.length - 1);
      const fraction = (lastShown + 1) / pages.length;
      const chapterIndex = chapters.findIndex(
        (chapter) => chapter.id === currentChapterId,
      );
      const mangaFraction =
        chapterIndex >= 0 && chapters.length > 0
          ? (chapterIndex + fraction) / chapters.length
          : undefined;
      const entry = {
        mangaId,
        chapterId: currentChapterId,
        chapterLabel,
        chapterNumber: chapterNumber ?? null,
        mangaTitle,
        coverUrl: mangaCoverUrl,
        scrollFraction: fraction,
        mangaFraction,
        updatedAt: Date.now(),
      };
      lastRestoredAtRef.current = entry.updatedAt;
      saveProgress(entry);
      saveContinueHero({
        manga: {
          id: mangaId,
          title: mangaTitle,
          coverUrl: mangaCoverUrl,
          bannerUrl: null,
        },
        chapterId: currentChapterId,
        chapterLabel,
        chapterNumber: chapterNumber ?? null,
        scrollFraction: fraction,
        mangaFraction,
        updatedAt: entry.updatedAt,
      });
      if (index >= pages.length - step) {
        markChapterRead(mangaId, currentChapterId);
        markFinishedIfLastChapter(mangaId, currentChapterId, chapters);
      }
    },
    [
      pages.length,
      chapters,
      currentChapterId,
      mangaId,
      chapterLabel,
      chapterNumber,
      mangaTitle,
      mangaCoverUrl,
    ],
  );

  useEffect(() => {
    if (!hydrated) return;
    const chapterKey = `${mangaId}:${currentChapterId}`;
    if (initializedChapterRef.current === chapterKey) return;
    initializedChapterRef.current = chapterKey;
    const saved = getProgress(mangaId);
    lastRestoredAtRef.current = saved?.updatedAt ?? 0;

    const initial =
      saved?.chapterId === currentChapterId && saved.scrollFraction && pages.length > 0
        ? getPagedIndexFromFraction(saved.scrollFraction, pages.length)
        : 0;
    setSlideDir(null);
    setPagedIndex(initial);
    setProgress(0);

    // Moving on from the previous chapter (or starting the title) counts as
    // reading this one: save its first spread now, so leaving before the
    // first turn resumes here instead of on the previous chapter's last page.
    if (mode !== "webtoon" && saved?.chapterId !== currentChapterId) {
      const currentIndex = chapters.findIndex((c) => c.id === currentChapterId);
      const savedIndex = saved
        ? chapters.findIndex((c) => c.id === saved.chapterId)
        : -1;
      if (!saved || (currentIndex > 0 && savedIndex === currentIndex - 1)) {
        savePagedProgress(0, pageStep);
      }
    }
  }, [
    hydrated,
    mangaId,
    currentChapterId,
    pages.length,
    getPagedIndexFromFraction,
    mode,
    chapters,
    pageStep,
    savePagedProgress,
  ]);

  const displayProgress =
    isSinglePage || isTwoPage
      ? pages.length > 0
        ? (Math.min(pagedIndex + pageStep - 1, pages.length - 1) + 1) / pages.length
        : 0
      : progress;

  // Live chapter ETA from personal pace.
  const isWebtoonMode = mode === "webtoon";
  const remainingPages =
    pages.length <= 0
      ? 0
      : isWebtoonMode
        ? Math.max(0, pages.length - currentPage - 1)
        : Math.max(0, pages.length - (pagedIndex + pageStep));
  const etaLabel =
    remainingPages > 0
      ? formatEtaLeft(
          estimateChapterSeconds(remainingPages, secPerPage, isWebtoonMode),
        )
      : null;

  const imageFilterCss = useMemo(() => {
    let css = `brightness(${settings.brightness})`;
    if (settings.filter === "sepia") css += " sepia(0.35)";
    return css;
  }, [settings.brightness, settings.filter]);

  useEffect(() => {
    nextHrefRef.current = nextHref;
  }, [nextHref]);

  useEffect(() => {
    if (advanceTimerRef.current) {
      window.clearInterval(advanceTimerRef.current);
      advanceTimerRef.current = 0;
    }
    navigatingRef.current = false;
  }, [currentChapterId]);

  useEffect(() => {
    const markActive = () => {
      userActiveRef.current = true;
    };
    window.addEventListener("wheel", markActive, { passive: true });
    window.addEventListener("touchstart", markActive, { passive: true });
    window.addEventListener("pointerdown", markActive);
    window.addEventListener("keydown", markActive);
    return () => {
      window.removeEventListener("wheel", markActive);
      window.removeEventListener("touchstart", markActive);
      window.removeEventListener("pointerdown", markActive);
      window.removeEventListener("keydown", markActive);
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(
    () => () => {
      if (advanceTimerRef.current) window.clearInterval(advanceTimerRef.current);
      advanceTimerRef.current = 0;
      window.clearTimeout(controlsTimerRef.current);
    },
    [],
  );

  const stopAdvance = useCallback(() => {
    if (advanceTimerRef.current) {
      window.clearInterval(advanceTimerRef.current);
      advanceTimerRef.current = 0;
    }
    setAdvanceCount(null);
  }, []);

  const scheduleAdvance = useCallback(() => {
    if (advanceTimerRef.current || navigatingRef.current) return;
    const href = nextHrefRef.current;
    if (!href) return;
    let remaining = 3;
    setAdvanceCount(remaining);
    advanceTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        stopAdvance();
        navigatingRef.current = true;
        router.push(href);
      } else {
        setAdvanceCount(remaining);
      }
    }, 1000);
  }, [router, stopAdvance]);

  const setControls = useCallback((visible: boolean) => {
    controlsVisibleRef.current = visible;
    setControlsVisible(visible);
    if (isMobile) setUiHidden(!visible);
  }, [isMobile]);

  const showControls = useCallback(() => {
    if (isMobile) {
      setControls(true);
      window.clearTimeout(controlsTimerRef.current);
      controlsTimerRef.current = window.setTimeout(() => setControls(false), 3500);
    }
  }, [isMobile, setControls]);

  const hideChrome = useCallback(() => {
    if (!isMobile) return;
    if (open || settingsOpen) return;
    window.clearTimeout(controlsTimerRef.current);
    setControls(false);
  }, [isMobile, setControls, open, settingsOpen]);

  useEffect(() => {
    if (mode !== "webtoon") return;
    let saveTimer = 0;
    let pendingSave: (() => void) | null = null;
    const flushProgress = () => {
      window.clearTimeout(saveTimer);
      const save = pendingSave;
      pendingSave = null;
      save?.();
    };
    let progressRaf = 0;
    let latestProgress = 0;
    function onScroll() {
      if (document.visibilityState === "hidden") return;
      hideChrome();
      const doc = document.documentElement;
      const max = doc.scrollHeight - doc.clientHeight;
      const value = max > 0 ? Math.min(1, Math.max(0, doc.scrollTop / max)) : 0;
      latestProgress = value;
      // Coalesce progress updates to one per animation frame so sustained
      // scrolling doesn't re-render the whole reader on every scroll event.
      if (!progressRaf) {
        progressRaf = window.requestAnimationFrame(() => {
          progressRaf = 0;
          setProgress(latestProgress);
          if (latestProgress >= 0.95) {
            markChapterRead(mangaId, currentChapterId);
            markFinishedIfLastChapter(mangaId, currentChapterId, chapters);
          }
        });
      }
      window.clearTimeout(saveTimer);
      pendingSave = () => {
        if (!userActiveRef.current) return;
        const index = chapters.findIndex(
          (chapter) => chapter.id === currentChapterId,
        );
        const mangaFraction =
          index >= 0 && chapters.length > 0
            ? (index + value) / chapters.length
            : undefined;
        const entry = {
          mangaId,
          chapterId: currentChapterId,
          chapterLabel,
          chapterNumber: chapterNumber ?? null,
          mangaTitle,
          coverUrl: mangaCoverUrl,
          scrollFraction: value,
          mangaFraction,
          updatedAt: Date.now(),
        };
        saveProgress(entry);
        saveContinueHero({
          manga: {
            id: mangaId,
            title: mangaTitle,
            coverUrl: mangaCoverUrl,
            bannerUrl: null,
          },
          chapterId: currentChapterId,
          chapterLabel,
          chapterNumber: chapterNumber ?? null,
          scrollFraction: value,
          mangaFraction,
          updatedAt: entry.updatedAt,
        });
      };
      saveTimer = window.setTimeout(flushProgress, 600);
      if (userActiveRef.current && value >= 0.98 && settings.autoAdvance) {
        scheduleAdvance();
      } else {
        stopAdvance();
      }
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      flushProgress();
      if (progressRaf) window.cancelAnimationFrame(progressRaf);
      stopAdvance();
    };
  }, [
    mangaId,
    currentChapterId,
    chapterLabel,
    mangaTitle,
    mangaCoverUrl,
    chapters,
    scheduleAdvance,
    stopAdvance,
    hideChrome,
    mode,
    settings.autoAdvance,
  ]);

  useEffect(() => {
    if (mode !== "webtoon") return;
    const saved = getProgress(mangaId);
    if (!saved || saved.chapterId !== currentChapterId || !saved.scrollFraction) {
      return;
    }
    lastRestoredAtRef.current = saved.updatedAt;
    const restore = () => {
      if (userActiveRef.current) return;
      const doc = document.documentElement;
      const max = doc.scrollHeight - doc.clientHeight;
      if (max > 0) window.scrollTo(0, saved.scrollFraction * max);
    };
    restore();
    const onLoad = () => window.setTimeout(restore, 60);
    window.addEventListener("load", onLoad);
    const fallback = window.setTimeout(restore, 1200);
    return () => {
      window.removeEventListener("load", onLoad);
      window.clearTimeout(fallback);
    };
  }, [mangaId, currentChapterId, mode]);

  useEffect(() => {
    const onProgress = () => {
      if (userActiveRef.current) return;
      const saved = getProgress(mangaId);
      if (
        !saved ||
        saved.chapterId !== currentChapterId ||
        !saved.scrollFraction
      ) {
        return;
      }
      if (saved.updatedAt <= lastRestoredAtRef.current) return;
      lastRestoredAtRef.current = saved.updatedAt;
      if (mode !== "webtoon") {
        setPagedIndex(getPagedIndexFromFraction(saved.scrollFraction, pages.length));
      } else {
        const doc = document.documentElement;
        const max = doc.scrollHeight - doc.clientHeight;
        if (max > 0) window.scrollTo(0, saved.scrollFraction * max);
      }
    };
    window.addEventListener(PROGRESS_EVENT, onProgress);
    return () => window.removeEventListener(PROGRESS_EVENT, onProgress);
  }, [mode, mangaId, currentChapterId, pages.length, getPagedIndexFromFraction]);

  useEffect(() => {
    if (mode !== "webtoon") return;
    let raf = 0;
    function computeCurrentPage() {
      raf = 0;
      const threshold = window.scrollY + window.innerHeight * 0.35;
      let index = 0;
      for (let i = 0; i < pageRefs.current.length; i++) {
        const el = pageRefs.current[i];
        if (el && el.offsetTop <= threshold) index = i;
      }
      setCurrentPage(index);
    }
    function onScroll() {
      if (document.visibilityState === "hidden") return;
      if (!raf) raf = requestAnimationFrame(computeCurrentPage);
    }
    pageRefs.current.length = pages.length;
    computeCurrentPage();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [pages.length, mode]);

  useEffect(() => {
    if (mode !== "webtoon") return;
    const target = pendingScrollTargetRef.current;
    if (target == null) return;
    pendingScrollTargetRef.current = null;
    const raf = requestAnimationFrame(() => {
      const el = pageRefs.current[target];
      if (el) window.scrollTo(0, Math.max(0, el.offsetTop - 88));
    });
    return () => cancelAnimationFrame(raf);
  }, [mode]);

  const chapterPrefix =
    chapterNumber !== null && chapterNumber !== undefined
      ? `Chapter ${chapterNumber}`
      : null;

  // Webtoon pages load in reading order through a small queue: at most
  // WEBTOON_IN_FLIGHT downloads at once, refilled nearest-first as each page
  // settles, up to four pages in either direction. Native
  // lazy loading started every page within ~1250px at once, so on a phone
  // connection the page in view shared bandwidth with four or five others and
  // sat on its skeleton. Requested pages stay requested (no reload on scroll
  // back), and the page in view and the next are always requested at once.
  const [requestedPages, setRequestedPages] = useState<ReadonlySet<number>>(() => new Set());
  const [settledPages, setSettledPages] = useState<ReadonlySet<number>>(() => new Set());
  const onPageSettled = useCallback((index: number) => {
    setSettledPages((prev) => (prev.has(index) ? prev : new Set(prev).add(index)));
  }, []);
  if (mode === "webtoon" && pages.length > 0) {
    const wanted = pageLoadOrder(currentPage, pages.length);
    let inFlight = 0;
    for (const index of requestedPages) if (!settledPages.has(index)) inFlight++;
    // Until the first page lands, only the two on screen download, so the
    // chapter's opening page gets the connection (almost) to itself.
    const cap = settledPages.size === 0 ? 2 : WEBTOON_IN_FLIGHT;
    let next: Set<number> | null = null;
    for (const [rank, index] of wanted.entries()) {
      if (requestedPages.has(index)) continue;
      if (rank >= 2 && inFlight >= cap) break;
      next ??= new Set(requestedPages);
      next.add(index);
      inFlight++;
    }
    if (next) setRequestedPages(next);
  }

  // Memoize the webtoon page list so scrolling (which only changes `progress`
  // state) doesn't re-create and reconcile every <img> element each frame.
  const webtoonPageElements = useMemo(
    () =>
      pages.map((page, index) => (
        <div
          key={page.id}
          ref={(el) => {
            pageRefs.current[index] = el;
          }}
          // No `content-visibility: auto` here: pages that had scrolled into
          // view stayed "skipped" (no layout box) for up to ~1.4s on phones.
          // Known width/height already reserve each page's exact box.
        >
          <ReaderImage
            onFail={handlePageFail}
            src={page.image}
            alt={`${chapterPrefix ? `${chapterPrefix} · ` : ""}Page ${index + 1}`}
            width={page.width ?? undefined}
            height={page.height ?? undefined}
            priority={index === 0 ? "high" : "auto"}
            deferred={!requestedPages.has(index)}
            onSettled={() => onPageSettled(index)}
            className="block h-auto w-full"
            placeholderClassName="min-h-[60vh]"
          />
        </div>
      )),
    [pages, chapterPrefix, handlePageFail, requestedPages, onPageSettled],
  );

  const nextIndex = chapters.findIndex((chapter) => chapter.id === currentChapterId) + 1;
  const nextChapterLabel =
    nextIndex > 0 && nextIndex < chapters.length ? chapters[nextIndex].label : null;

  const switchMode = useCallback(
    (target: ReaderMode) => {
      if (target === "twopage" && isMobile) return;
      // Read the latest mode from the store to avoid stale closure when
      // the user taps modes rapidly before React has re-rendered.
      const currentMode = getReaderSettings().mode;
      if (target === currentMode) return;
      if (target === "webtoon") {
        pendingScrollTargetRef.current = pagedIndexRef.current;
      } else {
        const cp = currentPageRef.current;
        const index = target === "twopage" ? Math.floor(cp / 2) * 2 : cp;
        setPagedIndex(index);
        if (getReaderSettings().mode === "webtoon") {
          savePagedProgress(index, target === "twopage" ? 2 : 1);
        }
        pendingScrollTargetRef.current = null;
        window.scrollTo(0, 0);
      }
      updateSettings({ mode: target });
    },
    [isMobile, updateSettings, savePagedProgress],
  );

  const toggleUi = useCallback(() => setUiHidden((value) => !value), []);

  const toggleControls = useCallback(() => {
    if (!isMobile) return;
    if (open || settingsOpen) {
      window.clearTimeout(controlsTimerRef.current);
      setControls(true);
      return;
    }
    const next = !controlsVisibleRef.current;
    if (next) {
      window.clearTimeout(controlsTimerRef.current);
      controlsTimerRef.current = window.setTimeout(() => setControls(false), 3500);
    } else {
      window.clearTimeout(controlsTimerRef.current);
    }
    setControls(next);
  }, [isMobile, setControls, open, settingsOpen]);

  const pageNext = useCallback(() => {
    if (pagedIndex < pages.length - pageStep) {
      setSlideDir(settings.direction === "rtl" ? -1 : 1);
      const next = Math.min(pagedIndex + pageStep, pages.length - 1);
      setPagedIndex(next);
      savePagedProgress(next, pageStep);
      hideChrome();
    } else if (nextHrefRef.current) {
      scheduleAdvance();
    }
  }, [pagedIndex, pages.length, pageStep, scheduleAdvance, hideChrome, settings.direction, savePagedProgress]);

  const pagePrev = useCallback(() => {
    if (pagedIndex > 0) {
      setSlideDir(settings.direction === "rtl" ? 1 : -1);
      const prev = Math.max(pagedIndex - pageStep, 0);
      setPagedIndex(prev);
      savePagedProgress(prev, pageStep);
      hideChrome();
    } else if (prevHref) {
      router.push(prevHref);
    }
  }, [pagedIndex, pageStep, prevHref, router, hideChrome, settings.direction, savePagedProgress]);

  const zoneNext = useCallback(() => {
    if (Date.now() - lastSwipeTimeRef.current < 450) return;
    if (settings.direction === "rtl") pagePrev();
    else pageNext();
  }, [settings.direction, pagePrev, pageNext]);

  const zonePrev = useCallback(() => {
    if (Date.now() - lastSwipeTimeRef.current < 450) return;
    if (settings.direction === "rtl") pageNext();
    else pagePrev();
  }, [settings.direction, pageNext, pagePrev]);

  const onTouchStart = useCallback((event: ReactTouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }, []);

  const onTouchEnd = useCallback(
    (event: ReactTouchEvent<HTMLDivElement>) => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start) return;
      const touch = event.changedTouches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy)) return;
      lastSwipeTimeRef.current = Date.now();
      if (dx < 0) {
        if (settings.direction === "ltr") pageNext();
        else pagePrev();
      } else {
        if (settings.direction === "ltr") pagePrev();
        else pageNext();
      }
    },
    [settings.direction, pageNext, pagePrev],
  );

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  }, []);

  const zoomIn = useCallback(() => {
    const value = Math.min(2, Number((settings.zoom + 0.25).toFixed(2)));
    updateSettings({ zoom: value });
  }, [settings.zoom, updateSettings]);

  const zoomOut = useCallback(() => {
    const value = Math.max(0.5, Number((settings.zoom - 0.25).toFixed(2)));
    updateSettings({ zoom: value });
  }, [settings.zoom, updateSettings]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (event.key === "Escape") {
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (open) {
          setOpen(false);
          return;
        }
        toggleUi();
        return;
      }
      if (typing || settingsOpen || open) return;
      if (event.key === "w") {
        switchMode("webtoon");
        return;
      }
      if (event.key === "s") {
        switchMode("paged");
        return;
      }
      if (event.key === "t") {
        switchMode("twopage");
        return;
      }
      if (event.key === "f") {
        toggleFullscreen();
        return;
      }
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomIn();
        return;
      }
      if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        zoomOut();
        return;
      }
      if (event.key === "0") {
        updateSettings({ zoom: 1 });
        return;
      }
      if (mode !== "webtoon") {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          if (settings.direction === "rtl") pageNext();
          else pagePrev();
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          if (settings.direction === "rtl") pagePrev();
          else pageNext();
        } else if (event.key === " ") {
          event.preventDefault();
          pageNext();
        }
      } else {
        if (event.key === "ArrowLeft" && prevHref) router.push(prevHref);
        if (event.key === "ArrowRight" && nextHref) router.push(nextHref);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    router,
    prevHref,
    nextHref,
    mode,
    settings.direction,
    pageNext,
    pagePrev,
    settingsOpen,
    open,
    toggleUi,
    switchMode,
    toggleFullscreen,
    zoomIn,
    zoomOut,
    updateSettings,
  ]);

  useEffect(() => {
    if (open && listRef.current) {
      const list = listRef.current;
      const active = list.querySelector<HTMLElement>('[data-active="true"]');
      if (active) {
        // Center within the menu without also scrolling the reader behind it.
        list.scrollTop +=
          active.getBoundingClientRect().top - list.getBoundingClientRect().top
          - (list.clientHeight - active.offsetHeight) / 2;
      }
    }
  }, [open]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onBeforeUnload = () => {
      document.body.style.overflow = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.body.style.overflow = "";
    };
  }, [settingsOpen]);

  const onViewportClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if ((event.target as HTMLElement).closest("button")) return;
      if (settings.tapZones) {
        const width = event.currentTarget.clientWidth;
        const x = event.clientX;
        if (x < width / 3 || x > (width * 2) / 3) return;
      }
      toggleControls();
    },
    [settings.tapZones, toggleControls],
  );

  useEffect(() => {
    if (!isMobile || settingsOpen || open || advanceCount !== null) return;
    window.clearTimeout(controlsTimerRef.current);
    controlsTimerRef.current = window.setTimeout(() => setControls(false), 3500);
  }, [isMobile, settingsOpen, open, advanceCount, setControls]);

  // Decode nearby pages for turns in either direction.
  useEffect(() => {
    if (mode === "webtoon" || pages.length === 0) return;
    let cancelled = false;
    // The spread on screen comes first (this shares the <img>'s request), so
    // warming never competes with the page being read; then one page at a
    // time, nearest first, so the next page never shares bandwidth either.
    const order = pageLoadOrder(pagedIndex, pages.length, pageStep);
    (async () => {
      for (const index of order) {
        if (cancelled) return;
        const nearby = index >= pagedIndex - pageStep && index < pagedIndex + pageStep * 2;
        await warmPageImage(pages[index].image, nearby ? "high" : "low");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, pages, pagedIndex, pageStep]);

  const nextChapterId = useMemo(() => {
    if (!nextHref) return null;
    const parts = nextHref.split("?")[0].split("/");
    return parts[parts.length - 1] ?? null;
  }, [nextHref]);

  // Depend on the threshold, not each scroll tick: the previous effect aborted
  // its own request on progress changes after marking it permanently preloaded.
  const nearChapterEnd = mode === "webtoon"
    ? displayProgress > 0.85
    : pagedIndex >= pages.length - (isTwoPage ? 3 : 2);

  useEffect(() => {
    if (!nextChapterId || !nearChapterEnd) return;
    const controller = new AbortController();
    fetch(
      `/api/preload-chapter?mangaId=${encodeURIComponent(mangaId)}&chapterId=${encodeURIComponent(nextChapterId)}&${nextHref?.split("?")[1] ?? ""}${triedAlternate ? "&alt=1" : ""}`,
      { signal: controller.signal },
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data?.pages?.length) {
          const first: string[] = data.pages.slice(0, 2);
          setPreloadUrls(first);
          for (const url of first) void warmPageImage(url, "low");
        }
        // The server now has the chapter cached, so prefetch the whole route:
        // the Next click then renders from memory instead of waiting on the
        // server behind the loading skeleton. Without "full", dynamic routes
        // only prefetch down to their loading boundary.
        if (nextHref) router.prefetch(nextHref, FULL_PREFETCH);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [mangaId, nextChapterId, nextHref, nearChapterEnd, triedAlternate, router]);

  const pageFit = isMobile ? "width" : settings.fit;

  const fitStyle =
    pageFit === "height"
      ? {
          maxHeight: "calc(100dvh - 9rem)",
          maxWidth: "calc(100vw - 2rem)",
          width: "auto",
        }
      : {
          maxHeight: "calc(100dvh - 9rem)",
          maxWidth: "100%",
          width: "100%",
          height: "auto",
        };

  const twoPageFitStyle =
    pageFit === "height"
      ? {
          maxHeight: "calc(100dvh - 9rem)",
          maxWidth: "calc(50vw - 1.5rem)",
          width: "auto",
        }
      : {
          maxHeight: "calc(100dvh - 9rem)",
          maxWidth: "calc(50vw - 1.5rem)",
          width: "100%",
          height: "auto",
        };

  const renderControls = (buttonClass: string, compact = false) => (
    <>
      <Link href="/" aria-label="Home" title="Home" className={buttonClass}>
        <HomeIcon />
      </Link>
      <Link
        href={mangaHref}
        aria-label="Manga details"
        title={mangaTitle}
        className={buttonClass}
      >
        <BookOpenIcon />
      </Link>
      <button
        type="button"
        onClick={() => {
          switchMode(mode === "webtoon" ? "paged" : "webtoon");
          showControls();
        }}
        aria-label={`Switch to ${mode === "webtoon" ? "paged" : "webtoon"} mode`}
        title={`Switch to ${mode === "webtoon" ? "paged" : "webtoon"} mode (shortcut: ${mode === "webtoon" ? "S" : "W"})`}
        className={buttonClass}
      >
        {mode === "webtoon" ? <PagedIcon /> : <ScrollIcon />}
      </button>
      <button
        type="button"
        onClick={() => {
          zoomIn();
          showControls();
        }}
        aria-label="Zoom in"
        title="Zoom in"
        className={buttonClass}
      >
        <ZoomInIcon />
      </button>
      <button
        type="button"
        onClick={() => {
          zoomOut();
          showControls();
        }}
        aria-label="Zoom out"
        title="Zoom out"
        className={buttonClass}
      >
        <ZoomOutIcon />
      </button>
      <button
        type="button"
        onClick={() => {
          setSettingsOpen((value) => !value);
          showControls();
        }}
        aria-label="Reader settings"
        title="Reader settings"
        className={buttonClass}
      >
        <SettingsIcon />
      </button>
      {fullscreenSupported && !compact && (
        <button
          type="button"
          onClick={() => {
            toggleFullscreen();
            showControls();
          }}
          aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
          title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
          className={buttonClass}
        >
          {isFullscreen ? <MinimizeIcon /> : <FullscreenIcon />}
        </button>
      )}
    </>
  );

  return (
    <div className="min-h-screen overflow-x-clip bg-zinc-950 pb-24">
      <div aria-hidden className="reader-status-edge" />
      {preloadUrls.map((url) => (
        <link key={url} rel="preload" as="image" referrerPolicy="no-referrer" href={url} />
      ))}

      <header className={`sticky top-0 z-20 border-b border-white/10 bg-zinc-950 md:bg-zinc-950/70 md:backdrop-blur-xl transition-all duration-300 ${uiHidden ? "pointer-events-none -translate-y-full opacity-0" : ""}`}>
        <div aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-white/5">
          <div
            className="h-full bg-red-500 transition-[width] duration-150 ease-out"
            style={{ width: `${Math.round(displayProgress * 100)}%` }}
          />
        </div>

        <div className="mx-auto flex max-w-4xl items-center gap-2 px-3 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-4">
          <Link
            href={mangaHref}
            aria-label={`Back to ${mangaTitle}`}
            className={iconButton}
          >
            <ChevronLeftIcon />
          </Link>

          <div className="relative min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                const willOpen = !open;
                setOpen(willOpen);
                setSettingsOpen(false);
                if (isMobile) {
                  window.clearTimeout(controlsTimerRef.current);
                  setControls(true);
                  if (!willOpen) {
                    controlsTimerRef.current = window.setTimeout(() => setControls(false), 3500);
                  }
                }
              }}
              aria-expanded={open}
              aria-controls="reader-chapter-list"
              className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left transition-colors duration-200 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold text-white">
                  {mangaTitle}
                </span>
                <span className="block truncate text-xs text-zinc-400">
                  {chapterLabel}
                  {etaLabel ? ` · ${etaLabel}` : ""}
                </span>
              </span>
              <ChevronDownIcon className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            </button>

            {open && (
              <>
                <button
                  type="button"
                  aria-label="Close chapter list"
                  tabIndex={-1}
                  className="fixed inset-0 z-30 cursor-default"
                  onClick={() => {
                    setOpen(false);
                    if (isMobile) {
                      window.clearTimeout(controlsTimerRef.current);
                      controlsTimerRef.current = window.setTimeout(() => setControls(false), 3500);
                    }
                  }}
                />
                <div
                  ref={listRef}
                  id="reader-chapter-list"
                  role="menu"
                  className={`${popoverSurface} [--bubble-from:.88] [--bubble-origin:top] absolute left-0 right-0 top-full z-40 mt-2 max-h-80 overflow-y-auto overscroll-y-contain p-1.5`}
                >
                  {chapters.map((chapter) => {
                    const isActive = chapter.id === currentChapterId;
                    const isRead = readChapters.has(chapter.id);
                    return (
                      <Link
                        key={chapter.id}
                        href={`/read/${mangaId}/${chapter.id}${chapter.number != null ? `?chapter=${chapter.number}` : ""}`}
                        prefetch={false}
                        data-active={isActive}
                        onClick={() => {
                          setOpen(false);
                          if (isMobile) {
                            window.clearTimeout(controlsTimerRef.current);
                            controlsTimerRef.current = window.setTimeout(() => setControls(false), 3500);
                          }
                        }}
                        className={`block rounded-xl px-3 py-2.5 text-sm transition-colors duration-150 ${
                          isActive
                            ? "bg-red-500/12 font-semibold text-red-200"
                            : "text-zinc-300 hover:bg-white/[0.07] hover:text-white"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          {isRead && (
                            <CheckIcon className="h-3.5 w-3.5 shrink-0 text-red-400" />
                          )}
                          <span className="truncate">{chapter.label}</span>
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {prevHref ? (
              <Link href={prevHref} prefetch={false} aria-label="Previous chapter" title="Previous chapter" className={iconButton}>
                <ChevronLeftIcon />
              </Link>
            ) : (
              <span aria-disabled="true" className={`${iconButton} cursor-not-allowed opacity-40`}>
                <ChevronLeftIcon />
              </span>
            )}
            {nextHref ? (
              <Link
                href={nextHref}
                prefetch={false}
                aria-label="Next chapter"
                title="Next chapter"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-red-500/40 bg-red-500/15 text-red-300 transition duration-200 active:scale-[0.97] hover:bg-red-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <ChevronRightIcon />
              </Link>
            ) : (
              <span aria-disabled="true" className={`${iconButton} cursor-not-allowed opacity-40`}>
                <ChevronRightIcon />
              </span>
            )}
          </div>
        </div>
      </header>

      {mode === "webtoon" ? (
        <>
          <nav className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-4 pt-5">
            {prevHref ? (
              <Link href={prevHref} prefetch={false} className={controlButton}>
                <ChevronLeftIcon className="h-4 w-4" />
                Previous
              </Link>
            ) : (
              <span
                aria-disabled="true"
                className={`${controlButton} cursor-not-allowed opacity-40`}
              >
                <ChevronLeftIcon className="h-4 w-4" />
                Previous
              </span>
            )}
            <span className="hidden text-xs font-medium uppercase tracking-widest text-zinc-500 sm:block">
              {chapterPrefix ? `${chapterPrefix} · ` : ""}Page {currentPage + 1} of{" "}
              {pages.length}
            </span>
            {nextHref ? (
              <Link
                href={nextHref}
                prefetch={false}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-sm font-semibold text-red-300 transition duration-200 active:scale-[0.97] hover:bg-red-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                Next
                <ChevronRightIcon className="h-4 w-4" />
              </Link>
            ) : (
              <span
                aria-disabled="true"
                className="inline-flex cursor-not-allowed items-center justify-center gap-2 rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-sm font-semibold text-red-300 opacity-40"
              >
                Next
                <ChevronRightIcon className="h-4 w-4" />
              </span>
            )}
          </nav>

          <div
            ref={contentRef}
            className="mx-auto mt-5 flex max-w-4xl flex-col px-0 sm:px-4"
            onTouchStart={(e) => {
              const t = e.touches[0];
              webtoonTouchStartRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
            }}
            onTouchEnd={(e) => {
              const start = webtoonTouchStartRef.current;
              webtoonTouchStartRef.current = null;
              if (!start) return;
              const t = e.changedTouches[0];
              const dist = Math.hypot(t.clientX - start.x, t.clientY - start.y);
              if (dist < 10 && Date.now() - start.time < 350) {
                toggleControls();
              }
            }}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("button, a")) return;
              if (typeof window !== "undefined" && !("ontouchstart" in window)) {
                toggleControls();
              }
            }}
            style={{
              transform: `scale(${displayZoom})`,
              transformOrigin: "top center",
              filter: imageFilterCss,
              gap: settings.webtoonLayout === "continuous" ? 0 : "var(--reader-page-gap)",
            }}
          >
              {webtoonPageElements}
          </div>

          <nav className="mx-auto mt-10 flex max-w-4xl flex-wrap items-center justify-center gap-3 px-4">
            {prevHref ? (
              <Link href={prevHref} prefetch={false} className={controlButton}>
                <ChevronLeftIcon className="h-4 w-4" />
                Previous
              </Link>
            ) : (
              <span
                aria-disabled="true"
                className={`${controlButton} cursor-not-allowed opacity-40`}
              >
                <ChevronLeftIcon className="h-4 w-4" />
                Previous
              </span>
            )}
            <Link
              href={mangaHref}
              prefetch={false}
              className={controlButton}
            >
              All Chapters
            </Link>
            {nextHref ? (
              <Link
                href={nextHref}
                prefetch={false}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-sm font-semibold text-red-300 transition duration-200 active:scale-[0.97] hover:bg-red-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                Next
                <ChevronRightIcon className="h-4 w-4" />
              </Link>
            ) : (
              <span
                aria-disabled="true"
                className="inline-flex cursor-not-allowed items-center justify-center gap-2 rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-sm font-semibold text-red-300 opacity-40"
              >
                Next
                <ChevronRightIcon className="h-4 w-4" />
              </span>
            )}
          </nav>
        </>
      ) : (
        <div className="relative z-0">
          <div
            ref={pagedViewportRef}
            className={`relative z-0 flex min-h-[calc(100dvh-4rem)] items-center bg-zinc-950 px-0 py-8 sm:px-4 ${
              pagedZoomed
                ? "max-h-[calc(100dvh-4rem)] overflow-auto"
                : "justify-center overflow-hidden"
            }`}
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
            onClick={onViewportClick}
          >
            <div
              key={`${pagedIndex}-${isTwoPage ? "two" : "one"}`}
              className={`${slideDir === 1 ? "animate-page-next" : slideDir === -1 ? "animate-page-prev" : ""} ${
                pagedZoomed ? "m-auto shrink-0" : ""
              }`}
            >
              <div
                className={
                  zoomedSize
                    ? "relative shrink-0"
                    : "flex items-center justify-center"
                }
                style={
                  zoomedSize
                    ? { width: zoomedSize.width, height: zoomedSize.height }
                    : undefined
                }
              >
                {isTwoPage ? (
                <div
                  ref={spreadRef}
                  className={`flex items-center justify-center gap-2 sm:gap-3 ${
                    settings.direction === "rtl" ? "flex-row-reverse" : ""
                  } ${zoomedSize ? "absolute left-1/2 top-1/2" : ""}`}
                  style={{
                    transform: zoomedSize
                      ? `translate(-50%, -50%) scale(${displayZoom})`
                      : `scale(${displayZoom})`,
                    transformOrigin: "center",
                    filter: imageFilterCss,
                    willChange: "transform",
                  }}
                >
                  {settings.direction === "rtl" && pages[pagedIndex + 1] && (
                    <ReaderImage
                      onFail={handlePageFail}
                      key={`${pages[pagedIndex + 1]?.id}-right`}
                      src={pages[pagedIndex + 1]?.image ?? ""}
                      alt={`${chapterPrefix ? `${chapterPrefix} · ` : ""}Page ${pagedIndex + 2}`}
                      width={pages[pagedIndex + 1]?.width}
                      height={pages[pagedIndex + 1]?.height}
                      priority="high"
                      className="rounded-lg object-contain shadow-2xl shadow-zinc-950/60 ring-1 ring-white/5"
                      style={twoPageFitStyle}
                    />
                  )}
                  <ReaderImage
                    onFail={handlePageFail}
                    key={`${pages[pagedIndex]?.id}-left`}
                    src={pages[pagedIndex]?.image ?? ""}
                    alt={`${chapterPrefix ? `${chapterPrefix} · ` : ""}Page ${pagedIndex + 1}`}
                    width={pages[pagedIndex]?.width}
                    height={pages[pagedIndex]?.height}
                    priority="high"
                    className="rounded-lg object-contain shadow-2xl shadow-zinc-950/60 ring-1 ring-white/5"
                    style={twoPageFitStyle}
                  />
                  {settings.direction === "ltr" && pages[pagedIndex + 1] && (
                    <ReaderImage
                      onFail={handlePageFail}
                      key={`${pages[pagedIndex + 1]?.id}-left`}
                      src={pages[pagedIndex + 1]?.image ?? ""}
                      alt={`${chapterPrefix ? `${chapterPrefix} · ` : ""}Page ${pagedIndex + 2}`}
                      width={pages[pagedIndex + 1]?.width}
                      height={pages[pagedIndex + 1]?.height}
                      priority="high"
                      className="rounded-lg object-contain shadow-2xl shadow-zinc-950/60 ring-1 ring-white/5"
                      style={twoPageFitStyle}
                    />
                  )}
                </div>
              ) : (
                <div
                  ref={spreadRef}
                  className={zoomedSize ? "absolute left-1/2 top-1/2" : undefined}
                  style={{
                    transform: zoomedSize
                      ? `translate(-50%, -50%) scale(${displayZoom})`
                      : `scale(${displayZoom})`,
                    transformOrigin: "center",
                    filter: imageFilterCss,
                    willChange: "transform",
                  }}
                >
                  <ReaderImage
                    onFail={handlePageFail}
                    key={pages[pagedIndex]?.id}
                    src={pages[pagedIndex]?.image ?? ""}
                    alt={`${chapterPrefix ? `${chapterPrefix} · ` : ""}Page ${pagedIndex + 1}`}
                    width={pages[pagedIndex]?.width}
                    height={pages[pagedIndex]?.height}
                    priority="high"
                    className="rounded-lg object-contain shadow-2xl shadow-zinc-950/60 ring-1 ring-white/5"
                    style={fitStyle}
                  />
                </div>
              )}
            </div>
            </div>

            {settings.tapZones && (
              <>
                <button
                  type="button"
                  onClick={zonePrev}
                  aria-label="Previous page"
                  title="Previous page"
                  tabIndex={-1}
                  // Clicking must not leave focus here: after a key press (e.g. Escape)
                  // Chrome would draw a focus ring whose edge shows as a line.
                  onMouseDown={(event) => event.preventDefault()}
                  className="absolute inset-y-0 left-0 z-10 w-1/3 outline-none"
                />
                <button
                  type="button"
                  onClick={zoneNext}
                  aria-label="Next page"
                  title="Next page"
                  tabIndex={-1}
                  onMouseDown={(event) => event.preventDefault()}
                  className="absolute inset-y-0 right-0 z-10 w-1/3 outline-none"
                />
              </>
            )}

          </div>
          {/* Keep the indicator outside the scrollable zoom viewport. */}
          <div className="pointer-events-none absolute bottom-4 left-1/2 z-10 -translate-x-1/2">
            <span className="whitespace-nowrap rounded-full border border-white/10 bg-zinc-950/70 px-3 py-1 text-xs font-semibold text-zinc-300 backdrop-blur-xl">
              {isTwoPage
                ? `${pagedIndex + 1}–${Math.min(pagedIndex + 2, pages.length)} / ${pages.length}`
                : `${pagedIndex + 1} / ${pages.length}`}
              {etaLabel ? ` · ${etaLabel}` : ""}
            </span>
          </div>
        </div>
      )}

      <nav
        aria-label="Reader controls"
        className={`fixed right-3 top-1/2 z-30 hidden -translate-y-1/2 flex-col items-center gap-1.5 rounded-full border border-zinc-700/50 bg-zinc-950/70 py-2 shadow-[0_8px_40px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.08)] ring-1 ring-inset ring-white/10 backdrop-blur-xl transition-opacity duration-300 sm:right-5 sm:flex ${uiHidden ? "pointer-events-none opacity-0" : "opacity-100"}`}
      >
        {renderControls(railButton)}
      </nav>

      {!open && !settingsOpen && advanceCount === null && !uiHidden && (
        <div
          className={`fixed inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-4 transition-all duration-300 sm:hidden ${
            controlsVisible
              ? "translate-y-0 opacity-100"
              : "pointer-events-none translate-y-4 opacity-0"
          }`}
        >
          <div className="flex items-center gap-1 rounded-full border border-zinc-700/50 bg-zinc-950/70 px-1.5 py-1.5 shadow-[0_8px_40px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.08)] ring-1 ring-inset ring-white/10 backdrop-blur-xl">
            {renderControls(mobileRailButton, true)}
          </div>
        </div>
      )}

      {advanceCount !== null && (
        <div
          role="status"
          className="fixed inset-x-0 bottom-6 z-30 flex justify-center px-4"
        >
          <div className="flex items-center gap-4 rounded-full border border-red-500/40 bg-zinc-950/70 px-5 py-2.5 shadow-[0_8px_40px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.08)] ring-1 ring-inset ring-white/10 backdrop-blur-xl">
            <p className="min-w-0 text-sm text-zinc-300">
              {nextChapterLabel ? (
                <>
                  Next:{" "}
                  <span className="font-semibold text-white">
                    {nextChapterLabel}
                  </span>{" "}
                  in <span className="font-bold text-red-300">{advanceCount}</span>
                </>
              ) : (
                <>
                  Next chapter in{" "}
                  <span className="font-bold text-red-300">{advanceCount}</span>
                </>
              )}
            </p>
            <button
              type="button"
              onClick={stopAdvance}
              className={`rounded-full border border-white/10 px-3 py-1 text-xs font-semibold text-zinc-300 transition-colors duration-200 hover:border-red-400/50 hover:text-white ${focusRing}`}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {settingsOpen && (
        <div
          ref={settingsDialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="Reader settings"
          onClick={() => setSettingsOpen(false)}
          className="animate-sheet-fade-in fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/80 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="animate-modal-in relative w-full max-w-md overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl shadow-zinc-950/60"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
              <h2 className="text-base font-bold tracking-tight text-white">
                Reader Settings
              </h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
                className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition duration-200 hover:bg-zinc-800 hover:text-zinc-100 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <CloseIcon />
              </button>
            </div>

            <div className="max-h-[70vh] space-y-6 overflow-y-auto px-6 py-5">
              <section>
                <SectionLabel>Reading mode</SectionLabel>
                <Segmented
                  value={mode}
                  onChange={(value) => switchMode(value)}
                  options={[
                    { value: "webtoon" as const, label: "Webtoon" },
                    { value: "paged" as const, label: "Paged" },
                    { value: "twopage" as const, label: isMobile ? "2-Page (Desktop)" : "2-Page", disabled: isMobile },
                  ]}
                />
                {mode === "twopage" && (
                  <p className="mt-2 text-xs text-zinc-400">
                    {isMobile
                      ? "Two-page spread mode requires a tablet or desktop display. Single pages are currently shown on this device."
                      : "Two-page spreads are shown side by side."}
                  </p>
                )}
              </section>

              {mode === "webtoon" && (
                <section>
                  <SectionLabel>Webtoon layout</SectionLabel>
                  <Segmented
                    value={settings.webtoonLayout}
                    onChange={(value: WebtoonLayout) => updateSettings({ webtoonLayout: value })}
                    options={[
                      { value: "gapped" as const, label: "Gapped" },
                      { value: "continuous" as const, label: "Continuous" },
                    ]}
                  />
                  <p className="mt-2 text-xs text-zinc-500">
                    Continuous mode removes gaps between pages for a seamless
                    scroll.
                  </p>
                </section>
              )}

              {mode !== "webtoon" && (
                <>
                  <section>
                    <SectionLabel>Page fit</SectionLabel>
                    <Segmented
                      value={settings.fit}
                      onChange={(value) => updateSettings({ fit: value })}
                      options={[
                        { value: "height" as const, label: "Fit height" },
                        { value: "width" as const, label: "Fit width" },
                      ]}
                    />
                  </section>
                  <Toggle
                    checked={settings.tapZones}
                    onChange={(value) => updateSettings({ tapZones: value })}
                    label="Tap zones (left / right edges)"
                  />
                </>
              )}

              <section>
                <div className="mb-2 flex items-center justify-between">
                  <SectionLabel>Brightness</SectionLabel>
                  <span className="text-xs font-semibold text-zinc-400">
                    {Math.round(settings.brightness * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.5}
                  step={0.05}
                  value={settings.brightness}
                  onChange={(event) =>
                    updateSettings({ brightness: Number(event.target.value) })
                  }
                  className="w-full cursor-pointer accent-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                  aria-label="Brightness"
                />
              </section>

              <section>
                <SectionLabel>Color filter</SectionLabel>
                <Segmented
                  value={settings.filter}
                  onChange={(value) => updateSettings({ filter: value })}
                  options={[
                    { value: "none" as const, label: "Normal" },
                    { value: "sepia" as const, label: "Sepia" },
                  ]}
                />
              </section>

              <Toggle
                checked={settings.autoAdvance}
                onChange={(value) => updateSettings({ autoAdvance: value })}
                label="Auto-advance to next chapter at the end"
              />

              <section>
                <SectionLabel>Keyboard shortcuts</SectionLabel>
                <dl className="space-y-1.5 text-sm">
                  {[
                    ["← / →", "Previous / next page"],
                    ["Space", "Next page"],
                    ["W / S / T", "Webtoon / Paged / 2-Page mode"],
                    ["F", "Fullscreen"],
                    ["+ / −", "Zoom in / out"],
                    ["0", "Reset zoom"],
                    ["Esc", "Hide UI or close dialogs"],
                  ].map(([keys, action]) => (
                    <div
                      key={keys}
                      className="flex items-center justify-between gap-4"
                    >
                      <dt className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-xs font-semibold text-zinc-200">
                        {keys}
                      </dt>
                      <dd className="text-right text-xs text-zinc-400">
                        {action}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>

              <div className="flex justify-end border-t border-zinc-800 pt-4">
                <button
                  type="button"
                  onClick={() =>
                    setReaderSettings({ ...DEFAULT_READER_SETTINGS })
                  }
                  className={`rounded-lg border border-white/10 bg-zinc-800/60 px-4 py-2 text-sm font-semibold text-zinc-300 transition-colors duration-200 hover:bg-zinc-700/60 hover:text-white ${focusRing}`}
                >
                  Reset defaults
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
