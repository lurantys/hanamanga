"use client";

import Image from "next/image";
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import type Hls from "hls.js";
import { audioLanguage, preferredAudio, DEFAULT_STYLE, setPrefs, usePrefs, type PlayerPrefs } from "@/lib/anime/player-prefs";
import { completeEpisode, getWatched, isWatched, saveHeroSnapshot, savePosition, startViewing } from "@/lib/anime/storage";
import { finishedAt, mergeSkips } from "@/lib/anime/skips";
import type { Playback, StreamSource, TrackId } from "@/lib/anime/stream";
import { isMovie, watchTitle, type Anime, type EpisodeInfo, type SkipSegment } from "@/lib/anime/types";
import { TIERS, tierLabel } from "@/lib/anime/upscale";
import { ctaPrimary, ctaSecondary, focusRing } from "@/lib/ui";
import { CloseIcon } from "@/components/icons";
import { LoadingIcon } from "@/components/LoadingIcon";
import { EpisodeRail } from "./EpisodeRail";
import {
  AudioIcon, DefaultViewIcon, EpisodesIcon, ExitFullscreenIcon, FullscreenIcon, GaugeIcon, KeyboardIcon, MutedIcon,
  NextIcon, PauseIcon, PipIcon, PlayIcon, PrevIcon, ReplayIcon, SeekIcon, ServerIcon, SettingsIcon, SlidersIcon,
  SparkleIcon, SubtitlesIcon, TheaterIcon, VolumeIcon, VolumeLowIcon,
} from "./icons";
import { chaptersFor, cuesAt, formatTime, SKIP_LABEL, type CueLine } from "./media";
import { MenuChoice, MenuHeader, MenuOption, MenuPanel, MenuRow, MenuToggle } from "./Menu";
import { Timeline } from "./Timeline";
import { useUpscaler, type UpscaleStatus } from "./useUpscaler";

export const TRACK_LABEL: Record<TrackId, string> = { ssub: "Subtitled", sub: "Hard subs", dub: "Dubbed" };

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const IDLE_MS = 2600;
const UP_NEXT_SECONDS = 8;
const SHORTCUTS: [string, string][] = [
  ["Space / K", "Play or pause"], ["← / →", "Back or forward 5s"], ["J / L", "Back or forward 10s"],
  ["↑ / ↓", "Volume"], ["M", "Mute"], ["C", "Subtitles"], ["F", "Fullscreen"], ["T", "Theater mode"],
  ["I", "Picture in picture"], ["S", "Skip opening or ending"], ["Shift N / P", "Next or previous episode"],
  ["< / >", "Slower or faster"], ["0 – 9", "Jump to 0–90%"], ["Hold", "Play at 2× speed"],
];

/** Shortcuts that only make sense beside an episode list. */
const EPISODE_KEYS = new Set(["T", "Shift N / P"]);

type Page = "root" | "quality" | "upscale" | "speed" | "subtitles" | "style" | "audio" | "server" | "shortcuts";
type Level = { height: number; index: number; bitrate: number };
type Toast = { id: number; text: string; action?: { label: string; run: () => void } };

export type PlayerProps = {
  anime: Anime;
  episode: EpisodeInfo;
  episodes: EpisodeInfo[];
  prev: number | null;
  next: EpisodeInfo | null;
  lookupProgress: number;
  status: "loading" | "ready" | "error";
  error?: string;
  tracks: Playback["tracks"];
  track: TrackId;
  source: StreamSource | null;
  /** Shown once per id, e.g. after switching to a backup server. */
  skips?: SkipSegment[];
  notice: { id: number; text: string } | null;
  theater: boolean;
  onTheater: () => void;
  onLanguage: (language: string, name: string) => void;
  onTrack: (track: TrackId) => void;
  onSource: (id: string) => void;
  onSourceFailed: (id: string, hadPlayed: boolean) => void;
  failedIds: readonly string[];
  onRetry: () => void;
  onEpisode: (episode: number) => void;
};

/** Widescreen films are cropped: 1920×1036 is still what everyone calls 1080p. */
const nominalHeight = (l?: { width: number; height: number }) => (l ? Math.max(l.height, Math.round((l.width * 9) / 16)) : 0);
const audioKey = (t: { name: string; lang?: string }) => t.name || t.lang || "";

export function Player(props: PlayerProps) {
  const { anime, episode, episodes, prev, next, status, source, track, tracks, theater } = props;
  const prefs = usePrefs();
  const language = preferredAudio(prefs);
  const rendition = prefs.audioLanguage?.name;

  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const subtitleRef = useRef<HTMLTrackElement>(null);
  const ambientRef = useRef<HTMLCanvasElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  /** Where playback is, per episode, so a new source picks up at the same second. */
  const position = useRef({ episode: 0, seconds: 0 });
  const loaded = useRef(false);
  const wantPlay = useRef(true);
  const lastSave = useRef(0);
  const cueKey = useRef("");
  const autoSkipped = useRef(new Set<string>());
  const idleTimer = useRef(0);
  const holdTimer = useRef(0);
  const holding = useRef(false);
  const lastTap = useRef({ at: 0, side: 0 });
  const nextId = useRef(1);

  const [playing, setPlaying] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [frameReady, setFrameReady] = useState(false);
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [ended, setEnded] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [showRemaining, setShowRemaining] = useState(false);
  const [idle, setIdle] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [fast, setFast] = useState(false);
  const [menu, setMenu] = useState<{ page: Page; from: Page | null; back: boolean } | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [pip, setPip] = useState(false);
  const [levels, setLevels] = useState<Level[]>([]);
  const [playingHeight, setPlayingHeight] = useState(0);
  const [audio, setAudio] = useState<{ list: { key: string; index: number; lang: string }[]; active: number }>({ list: [], active: -1 });
  const [cues, setCues] = useState<CueLine[]>([]);
  const [skip, setSkip] = useState<SkipSegment | null>(null);
  const [bezel, setBezel] = useState<{ id: number; icon: ReactNode } | null>(null);
  const [flash, setFlash] = useState<{ id: number; side: 1 | -1; amount: number } | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  // A new source means a new timeline: reset everything derived from the old one.
  const sourceKey = source ? `${episode.number}|${source.id}|${source.url}` : "";
  const [prevKey, setPrevKey] = useState(sourceKey);
  if (prevKey !== sourceKey) {
    setPrevKey(sourceKey);
    setLevels([]);
    setAudio({ list: [], active: -1 });
    setCues([]);
    setSkip(null);
    setEnded(false);
    setFrameReady(false);
    setLoadProgress(0);
    setStarted(false);
    setPlaying(false);
    setWaiting(false);
  }
  const [prevEpisode, setPrevEpisode] = useState(episode.number);
  if (prevEpisode !== episode.number) {
    setPrevEpisode(episode.number);
    setTime(0);
    setDuration(0);
    setDrawer(false);
  }

  // The server's own times fit its video best; community times fill the gaps.
  const { skips: communitySkips } = props;
  const skips = useMemo(
    () => mergeSkips([source?.skips ?? [], communitySkips ?? [], episode.skips ?? []], duration),
    [source, communitySkips, episode, duration],
  );
  const chapters = useMemo(() => chaptersFor(duration, skips), [duration, skips]);
  const activeLanguage = audio.list.find(a => a.index === audio.active)?.lang;
  const isDub = activeLanguage === "en" || (activeLanguage !== "ja" && track === "dub");
  const subtitlePref = isDub ? prefs.subtitles.dub : prefs.subtitles.sub;
  const subtitles = source?.subtitles ?? [];
  const subtitle = subtitlePref === "off" ? null
    : subtitles.find((s) => s.id === subtitlePref) ?? subtitles.find((s) => s.id === "english") ?? null;
  const sources = tracks.find((t) => t.id === track)?.sources ?? [];
  const movie = isMovie(anime);
  const title = movie ? anime.title : episode.title || `Episode ${episode.number}`;
  const loading = status === "loading" || (status === "ready" && !frameReady);
  const logoFill = frameReady ? 100 : source ? Math.max(40, loadProgress) : props.lookupProgress;
  const active = !playing || scrubbing || menu !== null || drawer || loading || ended;
  const hidden = idle && !active;

  /* ---------- feedback ---------- */

  const say = (text: string, action?: Toast["action"]) => setToast({ id: nextId.current++, text, action });
  const upscaler = useUpscaler({ videoRef, sourceKey, active: started && !pip, say });
  const pulse = (icon: ReactNode) => setBezel({ id: nextId.current++, icon });
  const wake = () => {
    setIdle(false);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(function rest() {
      // Never pull the controls away from under the mouse.
      const inUse = window.matchMedia("(hover: hover)").matches && rootRef.current?.querySelector('[data-edge="bottom"]:hover');
      if (inUse) idleTimer.current = window.setTimeout(rest, IDLE_MS);
      else setIdle(true);
    }, IDLE_MS);
  };

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast((t) => (t?.id === toast.id ? null : t)), toast.action ? 6000 : 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  const onNotice = useEffectEvent((text: string) => say(text));
  const noticeId = props.notice?.id;
  const noticeText = props.notice?.text;
  useEffect(() => { if (noticeText) onNotice(noticeText); }, [noticeId, noticeText]);

  /* ---------- actions ---------- */

  const play = () => {
    wantPlay.current = true;
    // Rejected when the browser wants a click first; the big play button covers that.
    videoRef.current?.play().catch(() => setPlaying(false));
  };
  const togglePlay = (quiet = false) => {
    const v = videoRef.current;
    if (!v || !source) return;
    if (v.paused) { play(); if (!quiet) pulse(<PlayIcon className="h-8 w-8" />); }
    else { v.pause(); if (!quiet) pulse(<PauseIcon className="h-8 w-8" />); }
    wake();
  };
  const seekTo = (seconds: number) => {
    const v = videoRef.current;
    if (!v || !loaded.current || !v.duration) return;
    v.currentTime = Math.min(Math.max(0, seconds), v.duration - 0.1);
    setEnded(false);
    sync();
    wake();
  };
  const seekBy = (delta: number) => {
    const v = videoRef.current;
    if (!v || !loaded.current) return;
    const side = delta > 0 ? 1 : -1;
    seekTo(v.currentTime + delta);
    setFlash((f) => ({ id: nextId.current++, side, amount: (f?.side === side ? f.amount : 0) + Math.abs(delta) }));
  };
  const setVolume = (volume: number) => {
    const value = Math.round(Math.min(1, Math.max(0, volume)) * 100) / 100;
    setPrefs({ volume: value, muted: value === 0 });
    wake();
  };
  const toggleMute = () => setPrefs(prefs.muted || prefs.volume === 0 ? { muted: false, volume: prefs.volume || 0.5 } : { muted: true });
  const setSpeed = (speed: number) => { setPrefs({ speed }); say(`Speed ${speed}×`); };
  const stepSpeed = (direction: 1 | -1) => {
    const at = SPEEDS.indexOf(prefs.speed);
    setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, (at < 0 ? 2 : at) + direction))]);
  };
  const setSubtitle = (id: string) => setPrefs({ subtitles: { ...prefs.subtitles, [isDub ? "dub" : "sub"]: id } });
  const toggleSubtitles = () => {
    if (!subtitles.length) return say("No subtitles on this server");
    if (subtitle) { setSubtitle("off"); say("Subtitles off"); }
    else {
      const pick = subtitles.find((s) => s.id === "english") ?? subtitles[0];
      setSubtitle(pick.id);
      say(`Subtitles: ${pick.label}`);
    }
  };
  const setQuality = (height: number) => {
    setPrefs({ quality: height });
    const hls = hlsRef.current;
    // nextLevel swaps at the next segment, so the picture never stops.
    if (hls) hls.nextLevel = height ? pickLevel(levels, height) : -1;
    say(height ? `Switching to ${height}p` : "Quality: Auto");
  };
  const setAudioTrack = (index: number) => {
    const hls = hlsRef.current;
    if (!hls) return;
    const selected = audio.list.find(a => a.index === index);
    if (!selected) return;
    props.onLanguage(selected.lang, selected.key);
    hls.audioTrack = index;
    setAudio((a) => ({ ...a, active: index }));
  };
  const toggleFullscreen = () => {
    const v = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) { void document.exitFullscreen(); return; }
    if (rootRef.current?.requestFullscreen) {
      rootRef.current.requestFullscreen()
        .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape"))
        .catch(() => {});
    } else v?.webkitEnterFullscreen?.(); // iPhone
  };
  const togglePip = () => {
    const v = videoRef.current;
    if (!v) return;
    if (document.pictureInPictureElement) void document.exitPictureInPicture();
    else void v.requestPictureInPicture?.().catch(() => say("Picture in picture isn’t available here"));
  };
  const runSkip = (segment: SkipSegment) => {
    if (segment.kind === "ending" && next && duration - segment.end < 6) props.onEpisode(next.number);
    else seekTo(segment.end);
  };
  const goTo = (number: number | null) => {
    if (number === null) return;
    wantPlay.current = true;
    save(true);
    props.onEpisode(number);
  };
  const openPage = (page: Page, back = false) => setMenu((m) => ({ page, from: m?.page ?? null, back }));
  const toggleMenu = (page: Page) => setMenu((m) => (m ? null : { page, from: null, back: false }));

  /* ---------- playback state ---------- */

  function save(force = false) {
    const v = videoRef.current;
    if (!v || !loaded.current || !v.duration || v.ended) return;
    if (!force && Date.now() - lastSave.current < 5000) return;
    // Opening an episode is not watching it.
    if (v.currentTime < 5) return;
    lastSave.current = Date.now();
    savePosition(anime, { thumbnail: episode.thumbnailUrl, episode: episode.number, seconds: v.currentTime, duration: v.duration, finishedAt: finishedAt(skips, v.duration) });
  }

  /** Runs every frame while playing: progress bar, subtitles and skip button. */
  function sync() {
    const v = videoRef.current;
    if (!v || !loaded.current) return;
    const t = v.currentTime;
    position.current = { episode: episode.number, seconds: t };
    rootRef.current?.style.setProperty("--p", String(v.duration ? t / v.duration : 0));
    setTime(Math.floor(t));

    const lines = subtitle ? cuesAt(subtitleRef.current?.track, t) : [];
    const key = lines.map((l) => l.html).join("\n");
    if (key !== cueKey.current) { cueKey.current = key; setCues(lines); }

    const segment = skips.find((s) => t >= s.start && t < s.end - 1) ?? null;
    if (segment?.start !== skip?.start || segment?.kind !== skip?.kind) {
      setSkip(segment);
      const id = segment && `${sourceKey}|${segment.kind}`;
      if (segment && id && prefs.autoSkip && segment.kind !== "preview" && !autoSkipped.current.has(id)) {
        autoSkipped.current.add(id);
        const undo = t;
        if (segment.kind === "ending" && next && prefs.autoplayNext && duration - segment.end < 6) goTo(next.number);
        else {
          seekTo(segment.end);
          say(`Skipped ${SKIP_LABEL[segment.kind].toLowerCase()}`, { label: "Undo", run: () => seekTo(undo) });
        }
      }
    }
  }

  const onFrame = useEffectEvent(sync);
  useEffect(() => {
    if (!playing) return;
    let id = requestAnimationFrame(function tick() { onFrame(); id = requestAnimationFrame(tick); });
    return () => cancelAnimationFrame(id);
  }, [playing]);

  /* ---------- loading a source ---------- */

  const resumePoint = useEffectEvent(() => {
    if (position.current.episode === episode.number) return position.current.seconds;
    const seen = getWatched(anime.key);
    const at = seen[episode.number];
    if (!at || at.s < 10 || isWatched(seen, episode.number)) return 0;
    say(`Resumed at ${formatTime(at.s)}`, { label: "Start over", run: () => seekTo(0) });
    return at.s;
  });
  const onLevels = useEffectEvent((hls: Hls) => {
    const best = new Map<number, Level>();
    hls.levels.forEach((l, index) => {
      const height = nominalHeight(l);
      const known = best.get(height);
      if (height && (!known || l.bitrate > known.bitrate)) best.set(height, { height, index, bitrate: l.bitrate });
    });
    const list = [...best.values()].sort((a, b) => b.height - a.height);
    setLevels(list);
    if (prefs.quality && list.length) hls.loadLevel = pickLevel(list, prefs.quality);
  });
  const onAudioTracks = useEffectEvent((hls: Hls) => {
    // Masters repeat each language per quality group: list it once.
    const list: { key: string; index: number; lang: string }[] = [];
    hls.audioTracks.forEach((t, index) => {
      if (!list.some((a) => a.key === audioKey(t))) list.push({ key: audioKey(t), index, lang: audioLanguage(t.lang, t.name) });
    });
    const wanted = list.find(a => a.lang === language && a.key === rendition)
      ?? list.find(a => a.lang === language)
      ?? list.find(a => a.lang === (track === "dub" ? "en" : "ja"));
    if (wanted && hls.audioTrack !== wanted.index) hls.audioTrack = wanted.index;
    setAudio({ list, active: wanted?.index ?? hls.audioTrack });
  });
  useEffect(() => {
    if (hlsRef.current) onAudioTracks(hlsRef.current);
  }, [language, rendition, track]);
  const onFailed = useEffectEvent((id: string, hadPlayed: boolean) => props.onSourceFailed(id, hadPlayed));
  const onReady = useEffectEvent(() => {
    const v = videoRef.current;
    if (!v) return;
    loaded.current = true;
    v.playbackRate = prefs.speed;
    setDuration(v.duration);
    setStarted(true);
    sync();
    if (wantPlay.current) play();
    wake();
  });

  const url = source?.url;
  const isM3U8 = source?.isM3U8;
  const id = source?.id;
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !url || !id) return;
    let dead = false;
    let hls: Hls | null = null;
    let recoveries = 0;
    let failed = false;
    // Milestones describe startup, not the download of the whole episode.
    let sample: number | undefined;
    let firstSegmentLoaded = false;
    const advance = (percent: number) => {
      if (!dead && !failed) setLoadProgress(previous => Math.max(previous, percent));
    };
    const start = resumePoint();
    const fail = () => {
      if (dead || failed) return;
      failed = true;
      onFailed(id, loaded.current);
    };
    const ready = () => {
      if (dead) return;
      if (!hls && start) v.currentTime = start;
      advance(hls ? 90 : 60);
      onReady();
    };
    v.addEventListener("loadedmetadata", ready);
    v.addEventListener("error", onVideoError);
    function onVideoError() { if (!hls) fail(); }

    void (async () => {
      const { default: HlsPlayer } = await import("hls.js");
      if (dead) return;
      // hls.js first even where the browser plays HLS itself: that is what makes quality and audio selectable.
      if (!isM3U8 || !HlsPlayer.isSupported()) { v.src = url; return; }
      const device = navigator as Navigator & {
        deviceMemory?: number;
        connection?: { saveData?: boolean; effectiveType?: string; type?: string };
      };
      const network = device.connection;
      const roomy = window.matchMedia("(pointer: fine)").matches && (device.deviceMemory ?? 8) >= 8
        && !network?.saveData && network?.type !== "cellular"
        && (!network?.effectiveType || network.effectiveType === "4g");
      hls = new HlsPlayer({
        startPosition: start || -1,
        backBufferLength: roomy ? 90 : 60,
        maxBufferLength: roomy ? 60 : 40,
        abrEwmaDefaultEstimate: 6_000_000,
        manifestLoadingMaxRetry: 1,
        fragLoadingMaxRetry: 3,
      });
      hlsRef.current = hls;
      const E = HlsPlayer.Events;
      hls.on(E.MANIFEST_PARSED, () => { advance(48); onLevels(hls!); });
      hls.on(E.LEVEL_LOADED, () => advance(55));
      hls.on(E.FRAG_LOADING, (_, { frag }) => {
        if (firstSegmentLoaded || frag.type !== "main" || frag.sn === "initSegment") return;
        window.clearInterval(sample);
        sample = window.setInterval(() => {
          const { loaded, total } = frag.stats;
          if (total > 0) advance(55 + Math.floor(25 * Math.min(1, loaded / total)));
        }, 100);
      });
      hls.on(E.FRAG_LOADED, (_, { frag }) => {
        if (firstSegmentLoaded || frag.type !== "main" || frag.sn === "initSegment") return;
        firstSegmentLoaded = true;
        window.clearInterval(sample);
        advance(80);
      });
      hls.on(E.AUDIO_TRACKS_UPDATED, () => onAudioTracks(hls!));
      hls.on(E.LEVEL_SWITCHED, (_e, data) => setPlayingHeight(nominalHeight(hls?.levels[data.level])));
      hls.on(E.ERROR, (_e, data) => {
        if (!data.fatal) return;
        if (data.type === HlsPlayer.ErrorTypes.MEDIA_ERROR && recoveries++ < 2) hls?.recoverMediaError();
        else fail();
      });
      hls.loadSource(url);
      hls.attachMedia(v);
    })();

    // A server that never answers should not spin forever.
    const giveUp = window.setTimeout(() => { if (!loaded.current) fail(); }, 20_000);
    return () => {
      dead = true;
      window.clearTimeout(giveUp);
      window.clearInterval(sample);
      loaded.current = false;
      v.removeEventListener("loadedmetadata", ready);
      v.removeEventListener("error", onVideoError);
      hls?.destroy();
      if (hlsRef.current === hls) hlsRef.current = null;
      if (!hls) { v.removeAttribute("src"); v.load(); }
    };
  }, [url, id, isM3U8]);

  /* ---------- keep the element in step with preferences ---------- */

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = prefs.volume;
    v.muted = prefs.muted;
  }, [prefs.volume, prefs.muted]);
  useEffect(() => {
    const v = videoRef.current;
    if (v) { v.defaultPlaybackRate = prefs.speed; v.playbackRate = fast ? 2 : prefs.speed; }
  }, [prefs.speed, fast]);

  // Hana draws subtitles itself; the browser only parses them. Native fullscreen and PiP get the native ones.
  useEffect(() => {
    const el = subtitleRef.current;
    const v = videoRef.current;
    if (!el || !v) return;
    const nativeOn = () => { el.track.mode = "showing"; };
    const nativeOff = () => { el.track.mode = "hidden"; };
    nativeOff();
    const events = [["webkitbeginfullscreen", nativeOn], ["webkitendfullscreen", nativeOff], ["enterpictureinpicture", nativeOn], ["leavepictureinpicture", nativeOff]] as const;
    events.forEach(([name, fn]) => v.addEventListener(name, fn));
    return () => events.forEach(([name, fn]) => v.removeEventListener(name, fn));
  }, [subtitle?.url]);

  /* ---------- saving ---------- */

  const flush = useEffectEvent(() => save(true));
  useEffect(() => {
    const onHide = () => flush();
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onHide);
      window.clearTimeout(idleTimer.current);
    };
  }, []);

  // React has no props for these two events.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const on = () => setPip(true);
    const off = () => setPip(false);
    v.addEventListener("enterpictureinpicture", on);
    v.addEventListener("leavepictureinpicture", off);
    return () => {
      v.removeEventListener("enterpictureinpicture", on);
      v.removeEventListener("leavepictureinpicture", off);
    };
  }, []);

  /* ---------- fullscreen, media keys, shortcuts ---------- */

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === rootRef.current && rootRef.current !== null);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const mediaAction = useEffectEvent((action: MediaSessionAction, details?: MediaSessionActionDetails) => {
    if (action === "play" || action === "pause") togglePlay(true);
    if (action === "seekbackward") seekBy(-10);
    if (action === "seekforward") seekBy(10);
    if (action === "seekto" && details?.seekTime !== undefined) seekTo(details.seekTime);
    if (action === "previoustrack") goTo(prev);
    if (action === "nexttrack") goTo(next?.number ?? null);
  });
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    session.metadata = new MediaMetadata({
      title: movie ? title : `E${episode.number} · ${title}`, artist: movie ? anime.studio ?? "" : anime.title, album: "Hana Anime",
      artwork: [episode.thumbnailUrl, anime.coverUrl].filter((src): src is string => !!src).map((src) => ({ src })),
    });
    const actions: MediaSessionAction[] = ["play", "pause", "seekbackward", "seekforward", "seekto", "previoustrack", "nexttrack"];
    actions.forEach((a) => { try { session.setActionHandler(a, (d) => mediaAction(a, d)); } catch { /* not supported here */ } });
    return () => actions.forEach((a) => { try { session.setActionHandler(a, null); } catch { /* not supported here */ } });
  }, [movie, anime.title, anime.studio, anime.coverUrl, episode.number, episode.thumbnailUrl, title]);

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.closest("input:not([type=range]), textarea, select, [contenteditable]")) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (key === "Escape") {
      if (menu) setMenu(null);
      else if (drawer) setDrawer(false);
      return;
    }
    // Focused controls keep their own keys.
    if ((key === " " || key === "Enter") && target.closest("button, a, [role=switch]")) return;
    if (key.startsWith("Arrow") && (target.closest("input, [role=dialog], [role=listbox]") || event.shiftKey)) return;
    const actions: Record<string, () => void> = {
      " ": () => togglePlay(), k: () => togglePlay(),
      j: () => seekBy(-10), l: () => seekBy(10), ArrowLeft: () => seekBy(-5), ArrowRight: () => seekBy(5),
      ArrowUp: () => { setVolume(prefs.volume + 0.05); say(`Volume ${Math.round(Math.min(1, prefs.volume + 0.05) * 100)}%`); },
      ArrowDown: () => { setVolume(prefs.volume - 0.05); say(`Volume ${Math.round(Math.max(0, prefs.volume - 0.05) * 100)}%`); },
      m: toggleMute, f: toggleFullscreen, t: props.onTheater, i: togglePip, c: toggleSubtitles,
      s: () => { if (skip) runSkip(skip); },
      "<": () => stepSpeed(-1), ">": () => stepSpeed(1), "?": () => toggleMenu("shortcuts"),
      ...(event.shiftKey ? { n: () => goTo(next?.number ?? null), p: () => goTo(prev) } : {}),
    };
    if (/^\d$/.test(key)) actions[key] = () => seekTo((Number(key) / 10) * duration);
    const run = actions[key];
    if (!run) return;
    event.preventDefault();
    if (event.repeat && !/^Arrow|^[jl]$/.test(key)) return;
    run();
    wake();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  /* ---------- ambient glow ---------- */

  const glow = prefs.ambient && playing && !fullscreen;
  useEffect(() => {
    const canvas = ambientRef.current;
    const v = videoRef.current;
    const context = canvas?.getContext("2d", { alpha: false });
    if (!glow || !canvas || !v || !context) return;
    const id = window.setInterval(() => {
      if (document.hidden || v.readyState < 2) return;
      // Blend into the previous frame so cuts fade instead of flashing.
      context.globalAlpha = 0.18;
      context.drawImage(v, 0, 0, canvas.width, canvas.height);
    }, 120);
    return () => window.clearInterval(id);
  }, [glow]);

  /* ---------- touch and click on the picture ---------- */

  const endHold = () => {
    window.clearTimeout(holdTimer.current);
    if (!holding.current) return false;
    setFast(false);
    // Let the click that follows this release pass without toggling playback.
    window.setTimeout(() => { holding.current = false; }, 50);
    return true;
  };
  const surface = {
    onPointerDown: (event: React.PointerEvent) => {
      if (event.button !== 0) return;
      window.clearTimeout(holdTimer.current);
      holdTimer.current = window.setTimeout(() => {
        if (!videoRef.current || videoRef.current.paused) return;
        holding.current = true;
        setFast(true);
      }, 450);
    },
    onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => {
      if (endHold() || event.pointerType === "mouse") return;
      const rect = event.currentTarget.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width;
      const side = x < 0.36 ? -1 : x > 0.64 ? 1 : 0;
      const quick = event.timeStamp - lastTap.current.at < 320;
      if (quick && side && side === lastTap.current.side) seekBy(side * 10);
      else if (hidden) wake();
      else setIdle(true);
      lastTap.current = { at: event.timeStamp, side };
    },
    onPointerCancel: endHold,
    onPointerLeave: endHold,
    onContextMenu: (event: React.MouseEvent) => { if (holding.current) event.preventDefault(); },
    onClick: (event: React.MouseEvent) => {
      if (holding.current || (event.nativeEvent as PointerEvent).pointerType !== "mouse") return;
      togglePlay(event.detail > 1);
      if (event.detail === 2) toggleFullscreen();
    },
  };
  /** Mouse clicks must not leave focus on a button, or Space would press it again. */
  const keepFocus = (event: React.MouseEvent) => { if (!(event.target as HTMLElement).closest("input")) event.preventDefault(); };

  const volume = prefs.muted ? 0 : prefs.volume;
  const VolumeGlyph = volume === 0 ? MutedIcon : volume < 0.5 ? VolumeLowIcon : VolumeIcon;
  const qualityLabel = prefs.quality && levels.length ? `${levels.find((l) => l.index === pickLevel(levels, prefs.quality))?.height}p`
    : playingHeight ? `Auto · ${playingHeight}p` : "Auto";
  const showSkip = skip && started && !ended && !menu;
  const titleArt = anime.logoUrl && failedLogo !== anime.logoUrl ? (
    <Image unoptimized src={anime.logoUrl} alt="" width={500} height={200} loading="eager" fetchPriority="high" referrerPolicy="no-referrer"
      onError={() => setFailedLogo(anime.logoUrl ?? null)}
      className="h-auto max-h-[24vh] w-full object-contain drop-shadow-lg" />
  ) : (
    <div className="flex flex-col items-center gap-2 text-center">
      <Image src="/logo-v2.png" alt="" width={48} height={48} />
      <span className="line-clamp-2 text-balance text-lg font-extrabold text-white sm:text-3xl">{anime.title}</span>
    </div>
  );
  const still = episode.thumbnailUrl || anime.bannerUrl || anime.coverUrl;
  const chrome = "player-chrome absolute inset-x-0 z-20";

  return (
    <div className={`relative isolate ${menu ? "max-sm:z-50" : ""}`}>
      <canvas
        ref={ambientRef} width={32} height={18} aria-hidden
        className={`pointer-events-none absolute inset-0 -z-10 hidden h-full w-full scale-105 blur-3xl saturate-150 transition-opacity duration-1000 sm:block ${glow ? "opacity-45" : "opacity-0"}`}
      />
      <div
        ref={rootRef}
        data-player-slot
        data-idle={hidden || undefined}
        aria-label={watchTitle(anime, episode.number)}
        role="region"
        className={`player-root relative aspect-video max-h-[calc(100dvh-5.5rem)] w-full select-none overflow-hidden bg-black sm:rounded-2xl sm:ring-1 sm:ring-white/10 ${focusRing}`}
        onPointerMove={(event) => { if (event.pointerType === "mouse") wake(); }}
        onFocusCapture={wake}
        onMouseLeave={() => { if (playing) setIdle(true); }}
      >
        <video
          ref={videoRef}
          playsInline
          crossOrigin="anonymous"
          className="h-full w-full object-contain"
          onPlay={() => { setPlaying(true); setEnded(false); wantPlay.current = true; saveHeroSnapshot(anime); }}
          onPause={() => {
            setPlaying(false);
            const v = videoRef.current;
            if (loaded.current && v && !v.ended) { wantPlay.current = false; save(true); }
          }}
          onLoadedData={() => setFrameReady(true)}
          onPlaying={({ currentTarget }) => {
            setFrameReady(true);
            setWaiting(false);
            startViewing(anime, episode.number, currentTarget.currentTime, currentTarget.duration, episode.thumbnailUrl);
          }}
          onCanPlay={() => setWaiting(false)}
          onWaiting={() => setWaiting(true)}
          onSeeked={() => sync()}
          onTimeUpdate={() => { sync(); save(); }}
          onDurationChange={() => { if (loaded.current) setDuration(videoRef.current?.duration || 0); }}
          onProgress={() => {
            const v = videoRef.current;
            if (!v?.duration) return;
            for (let i = 0; i < v.buffered.length; i++) {
              if (v.buffered.start(i) <= v.currentTime + 1 && v.buffered.end(i) >= v.currentTime) {
                rootRef.current?.style.setProperty("--b", String(v.buffered.end(i) / v.duration));
              }
            }
          }}
          onEnded={() => { completeEpisode(anime, episode.number, next?.number ?? null, videoRef.current?.duration, episode.thumbnailUrl); setPlaying(false); setEnded(true); }}
        >
          {subtitle && <track key={subtitle.url} ref={subtitleRef} kind="subtitles" src={subtitle.url} srcLang={subtitle.lang} label={subtitle.label} onLoad={() => sync()} onError={() => say("Subtitles didn’t load. Another server may have them.")} />}
        </video>
        {/* Upscaled copy of the picture, over the video it is made from */}
        <canvas
          ref={upscaler.canvasRef} aria-hidden data-upscaled={upscaler.status.state === "on" || undefined}
          className={`pointer-events-none absolute inset-0 h-full w-full object-contain ${upscaler.status.state === "on" ? "" : "invisible"}`}
        />

        {/* Still while the first frame loads */}
        <div aria-hidden className={`pointer-events-none absolute inset-0 grid place-items-center bg-black motion-safe:transition-opacity motion-safe:duration-300 ${loading ? "opacity-100" : "opacity-0"}`}>
          {still && <Image key={still} src={still} alt="" fill sizes="100vw" referrerPolicy="no-referrer" className="object-cover opacity-25" />}
          <div key={episode.number} className="relative w-1/2 max-w-sm">
            <div className="player-title-base">{titleArt}</div>
            <div
              className="absolute inset-0 opacity-75 motion-safe:transition-[clip-path] motion-safe:duration-300"
              style={{ clipPath: `inset(0 ${100 - logoFill}% 0 0)` }}
            >
              {titleArt}
            </div>
          </div>
        </div>

        <div className="absolute inset-0 z-10 touch-manipulation" {...surface} />

        <Subtitles cues={cues} prefs={prefs} raised={!hidden} />

        {/* Centre: spinner, feedback, touch controls */}
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          {status === "ready" && !loading && waiting && <span className="player-spinner text-red-500"><LoadingIcon className="h-12 w-12" /></span>}
          {bezel && (
            <span key={bezel.id} aria-hidden onAnimationEnd={() => setBezel(null)} className="player-bezel absolute hidden h-20 w-20 items-center justify-center rounded-full bg-zinc-950/60 text-white sm:flex">
              {bezel.icon}
            </span>
          )}
          {started && !waiting && !ended && !menu && (
            <div className={`player-chrome flex items-center gap-8 sm:hidden ${hidden ? "" : "pointer-events-auto"}`}>
              <button type="button" aria-label="Back 10 seconds" onClick={() => seekBy(-10)} className="player-button h-12! w-12!"><SeekIcon direction={-1} className="h-8 w-8" /></button>
              <button type="button" aria-label={playing ? "Pause" : "Play"} onClick={() => togglePlay(true)} className="player-button h-16! w-16! bg-zinc-950/50">
                {playing ? <PauseIcon className="h-8 w-8" /> : <PlayIcon className="h-8 w-8" />}
              </button>
              <button type="button" aria-label="Forward 10 seconds" onClick={() => seekBy(10)} className="player-button h-12! w-12!"><SeekIcon direction={1} className="h-8 w-8" /></button>
            </div>
          )}
          {started && !playing && !waiting && !ended && !menu && time === 0 && (
            <button type="button" aria-label="Play" onClick={() => togglePlay(true)} className="pointer-events-auto hidden h-20 w-20 items-center justify-center rounded-full bg-white text-zinc-950 shadow-2xl transition duration-200 hover:scale-105 active:scale-95 sm:flex">
              <PlayIcon className="h-9 w-9" />
            </button>
          )}
        </div>

        {flash && (
          <div
            key={flash.id} aria-hidden onAnimationEnd={() => setFlash(null)}
            className={`player-seek-flash pointer-events-none absolute inset-y-0 z-20 flex w-1/3 flex-col items-center justify-center gap-1 text-white ${
              flash.side === 1 ? "right-0 bg-[radial-gradient(ellipse_at_right,rgb(255_255_255/.16),transparent_70%)]" : "left-0 bg-[radial-gradient(ellipse_at_left,rgb(255_255_255/.16),transparent_70%)]"
            }`}
          >
            <span className="text-lg font-extrabold tabular-nums drop-shadow-lg">{flash.side === 1 ? "+" : "−"}{flash.amount}s</span>
          </div>
        )}
        {fast && <span className="player-toast absolute left-1/2 top-4 z-30 -translate-x-1/2 rounded-full bg-zinc-950/80 px-4 py-1.5 text-xs font-bold text-white ring-1 ring-white/10">2× speed</span>}

        {/* The page already shows the title, except in fullscreen */}
        {fullscreen && <div data-edge="top" className={`${chrome} pointer-events-none top-0 bg-gradient-to-b from-black/70 to-transparent px-4 pb-12 pt-3.5 sm:px-6 sm:pt-5`}>
          <p className="truncate text-sm font-bold text-white sm:text-base">{anime.title}</p>
          {!movie && <p className="mt-0.5 truncate text-xs text-zinc-300 sm:text-sm">E{episode.number}{episode.title ? ` · ${episode.title}` : ""}</p>}
        </div>}

        {/* Bottom */}
        <div data-edge="bottom" onMouseDown={keepFocus} className={`${chrome} bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-3 pb-1.5 pt-14 sm:px-5 sm:pb-3`}>
          <Timeline key={episode.number} duration={duration} time={time} chapters={chapters} thumbnailsUrl={source?.thumbnailsUrl} onSeek={seekTo} onScrub={setScrubbing} />
          <div className="mt-0.5 flex items-center gap-0.5 sm:mt-1 sm:gap-1">
            <button type="button" data-tip={playing ? "Pause (K)" : "Play (K)"} aria-label={playing ? "Pause" : "Play"} disabled={!started} onClick={() => { if (ended) seekTo(0); togglePlay(true); }} className="player-button hidden! sm:inline-flex!">
              {ended ? <ReplayIcon /> : playing ? <PauseIcon className="h-6 w-6" /> : <PlayIcon className="h-6 w-6" />}
            </button>
            {prev !== null && <button type="button" data-tip="Previous episode" aria-label="Previous episode" onClick={() => goTo(prev)} className="player-button hidden! md:inline-flex!"><PrevIcon /></button>}
            {next && <button type="button" data-tip={`Next: E${next.number}`} aria-label="Next episode" onClick={() => goTo(next.number)} className="player-button"><NextIcon /></button>}
            <button type="button" data-tip="Back 10s (J)" aria-label="Back 10 seconds" disabled={!started} onClick={() => seekBy(-10)} className="player-button hidden! sm:inline-flex!"><SeekIcon direction={-1} /></button>
            <button type="button" data-tip="Forward 10s (L)" aria-label="Forward 10 seconds" disabled={!started} onClick={() => seekBy(10)} className="player-button hidden! sm:inline-flex!"><SeekIcon direction={1} /></button>
            <div className="group/volume flex items-center">
              <button type="button" data-tip={volume ? "Mute (M)" : "Unmute (M)"} aria-label={volume ? "Mute" : "Unmute"} onClick={toggleMute} className="player-button"><VolumeGlyph /></button>
              <input
                type="range" min={0} max={1} step={0.01} value={volume} aria-label="Volume"
                onChange={(event) => setVolume(Number(event.target.value))}
                className="player-volume w-0 opacity-0 transition-[width,opacity,margin] duration-300 ease-out group-hover/volume:mx-1.5 group-hover/volume:w-20 group-hover/volume:opacity-100 focus-visible:mx-1.5 focus-visible:w-20 focus-visible:opacity-100 pointer-coarse:hidden"
                style={{ "--v": volume } as React.CSSProperties}
              />
            </div>
            <button type="button" aria-label="Switch between elapsed and remaining time" onClick={() => setShowRemaining((v) => !v)} className={`rounded px-1.5 text-xs font-semibold tabular-nums text-zinc-200 sm:text-[13px] ${focusRing}`}>
              {showRemaining ? `−${formatTime(duration - time)}` : formatTime(time)} <span className="text-zinc-500">/ {formatTime(duration)}</span>
            </button>
            <span className="flex-1" />
            {!movie && <button type="button" data-tip="Episodes" aria-label="Episodes" onClick={() => setDrawer(true)} className={`player-button ${theater || fullscreen ? "" : "hidden!"}`}><EpisodesIcon /></button>}
            <button type="button" data-tip="Subtitles (C)" aria-label="Subtitles" aria-pressed={subtitle !== null} onClick={() => toggleMenu("subtitles")} className="player-button">
              <SubtitlesIcon />
              <span aria-hidden className={`absolute bottom-1 h-0.5 rounded-full bg-red-500 transition-[width] duration-300 ${subtitle ? "w-4" : "w-0"}`} />
            </button>
            <button type="button" data-tip="Settings" aria-label="Settings" aria-haspopup="dialog" aria-expanded={menu !== null && menu.page !== "subtitles"} onClick={() => toggleMenu("root")} className="player-button">
              <SettingsIcon />
              {(playingHeight >= 1080) && <span aria-hidden className="absolute right-0 top-0.5 rounded bg-red-500 px-1 text-[8px] font-black leading-3 text-white">HD</span>}
            </button>
            <button type="button" data-tip="Picture in picture (I)" aria-label="Picture in picture" aria-pressed={pip} disabled={!started} onClick={togglePip} className="player-button hidden! sm:inline-flex!"><PipIcon /></button>
            {!fullscreen && !movie && (
              <button type="button" data-tip={theater ? "Default view (T)" : "Theater mode (T)"} aria-label={theater ? "Default view" : "Theater mode"} aria-pressed={theater} onClick={props.onTheater} className="player-button hidden! lg:inline-flex!">
                {theater ? <DefaultViewIcon /> : <TheaterIcon />}
              </button>
            )}
            <button type="button" data-tip={fullscreen ? "Exit (F)" : "Fullscreen (F)"} aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"} onClick={toggleFullscreen} className="player-button">
              {fullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}
            </button>
          </div>
        </div>

        {/* Skip, toast, up next */}
        {showSkip && (
          <button
            key={skip.kind} type="button" onClick={() => runSkip(skip)}
            className={`player-toast absolute right-4 z-20 inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-xs font-bold text-zinc-950 shadow-[0_12px_32px_rgba(0,0,0,0.5)] transition-[bottom,background-color,scale] duration-300 hover:bg-zinc-200 active:scale-95 sm:right-6 sm:px-5 sm:py-2.5 sm:text-sm ${focusRing} ${hidden ? "bottom-6 sm:bottom-10" : "bottom-20 sm:bottom-28"}`}
          >
            {skip.kind === "ending" && next && duration - skip.end < 6 ? "Next Episode" : `Skip ${SKIP_LABEL[skip.kind]}`}
            <NextIcon className="h-3.5 w-3.5" />
          </button>
        )}
        {toast && (
          <div key={toast.id} role="status" className={`player-toast absolute left-4 z-20 flex items-center gap-3 rounded-full border border-white/10 bg-zinc-950/85 py-2 pl-4 pr-4 text-xs font-semibold text-zinc-100 shadow-xl transition-[bottom] duration-300 sm:left-6 ${hidden ? "bottom-6" : "bottom-20 sm:bottom-28"}`}>
            {toast.text}
            {toast.action && <button type="button" onClick={() => { toast.action?.run(); setToast(null); }} className="font-bold text-red-400 hover:text-red-300">{toast.action.label}</button>}
          </div>
        )}
        {ended && next && <UpNext next={next} image={next.thumbnailUrl || anime.bannerUrl} auto={prefs.autoplayNext} onPlay={() => goTo(next.number)} onReplay={() => { seekTo(0); play(); }} />}
        {ended && !next && (
          <div className="player-toast absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-black/75 px-6 text-center">
            <p className="text-lg font-extrabold text-white sm:text-2xl">{anime.status === "FINISHED" ? "That’s the whole series" : "You’re all caught up"}</p>
            <button type="button" onClick={() => { seekTo(0); play(); }} className={ctaSecondary}><ReplayIcon className="h-4 w-4" />Watch again</button>
          </div>
        )}

        {status === "error" && (
          <div role="alert" className="player-toast absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/70 px-6 text-center">
            <p className="text-base font-extrabold text-white sm:text-xl">This {movie ? "movie" : "episode"} won’t load</p>
            <p className="max-w-sm text-xs leading-relaxed text-zinc-400 sm:text-sm">{props.error}</p>
            <div className="mt-1 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={props.onRetry} className={ctaPrimary}><ReplayIcon className="h-4 w-4" />Try again</button>
              {sources.length > 0 && (
                <button type="button" onClick={() => openPage("server")} className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/20">Switch server</button>
              )}
            </div>
          </div>
        )}

        {/* Menus */}
        {menu && (
          <MenuPanel page={menu.page} back={menu.back} label="Player settings" onClose={() => setMenu(null)}>
            {menu.page === "root" && (
              <>
                <MenuHeader title="Settings" />
                <MenuRow icon={<SlidersIcon className="h-4 w-4" />} label="Quality" value={qualityLabel} onClick={() => openPage("quality")} />
                <MenuRow icon={<SparkleIcon className="h-4 w-4" />} label="Upscaling" value={upscaleLabel(upscaler.supported, prefs.upscale, upscaler.status)} onClick={() => openPage("upscale")} />
                <MenuRow icon={<GaugeIcon className="h-4 w-4" />} label="Speed" value={prefs.speed === 1 ? "Normal" : `${prefs.speed}×`} onClick={() => openPage("speed")} />
                <MenuRow icon={<SubtitlesIcon className="h-4 w-4" />} label="Subtitles" value={subtitle?.label ?? "Off"} onClick={() => openPage("subtitles")} />
                <MenuRow icon={<AudioIcon className="h-4 w-4" />} label="Audio" value={audio.list.find((a) => a.index === audio.active)?.key ?? TRACK_LABEL[track]} onClick={() => openPage("audio")} />
                <MenuRow icon={<ServerIcon className="h-4 w-4" />} label="Playback server" value={source?.name} onClick={() => openPage("server")} />
                <div role="separator" className="my-1.5 h-px bg-white/10" />
                {!movie && <MenuToggle label="Autoplay next episode" checked={prefs.autoplayNext} onChange={(autoplayNext) => setPrefs({ autoplayNext })} />}
                <MenuToggle label="Skip openings automatically" checked={prefs.autoSkip} onChange={(autoSkip) => setPrefs({ autoSkip })} />
                <div className="hidden sm:block">
                  <MenuToggle label="Ambient glow" checked={prefs.ambient} onChange={(ambient) => setPrefs({ ambient })} />
                  <div role="separator" className="my-1.5 h-px bg-white/10" />
                  <MenuRow icon={<KeyboardIcon className="h-4 w-4" />} label="Keyboard shortcuts" onClick={() => openPage("shortcuts")} />
                </div>
              </>
            )}
            {menu.page === "upscale" && (
              <>
                <MenuHeader title="Upscaling" onBack={() => openPage("root", true)} />
                {upscaler.supported ? (
                  <>
                    <MenuOption selected={prefs.upscale === "off"} onClick={() => setPrefs({ upscale: "off" })}>Off</MenuOption>
                    <MenuOption selected={prefs.upscale === "auto"} hint="Best for this device" onClick={() => setPrefs({ upscale: "auto" })}>Auto</MenuOption>
                    {TIERS.map((t) => <MenuOption key={t.id} selected={prefs.upscale === t.id} hint={t.hint} onClick={() => setPrefs({ upscale: t.id })}>{t.label}</MenuOption>)}
                    <MenuChoice label="Sharpen up to" value={prefs.upscaleTo} onChange={(upscaleTo) => setPrefs({ upscaleTo })} options={[{ value: 0, label: "My screen" }, { value: 1440, label: "2K" }, { value: 2160, label: "4K" }]} />
                    <p role="status" className="px-3 pb-2 pt-1 text-xs leading-relaxed text-zinc-500">{upscaleNote(upscaler.status)}</p>
                  </>
                ) : (
                  <p className="px-3 pb-3 pt-1 text-xs leading-relaxed text-zinc-500">This browser can’t do it. Try an up-to-date Chrome or Edge, or Safari 26 and later.</p>
                )}
              </>
            )}
            {menu.page === "quality" && (
              <>
                <MenuHeader title="Quality" onBack={() => openPage("root", true)} />
                <MenuOption selected={!prefs.quality} hint={playingHeight ? `${playingHeight}p now` : undefined} onClick={() => setQuality(0)}>Auto</MenuOption>
                {levels.map((l) => (
                  <MenuOption key={l.height} selected={prefs.quality > 0 && pickLevel(levels, prefs.quality) === l.index} hint={`${(l.bitrate / 1e6).toFixed(1)} Mbps`} onClick={() => setQuality(l.height)}>
                    {l.height}p{l.height >= 1080 && <span className="ml-1.5 rounded bg-red-500 px-1 py-0.5 text-[9px] font-black text-white">HD</span>}
                  </MenuOption>
                ))}
                {levels.length < 2 && <p className="px-3 py-2 text-xs text-zinc-500">This server only offers one quality.</p>}
              </>
            )}
            {menu.page === "speed" && (
              <>
                <MenuHeader title="Speed" onBack={() => openPage("root", true)} />
                {SPEEDS.map((s) => <MenuOption key={s} selected={prefs.speed === s} onClick={() => setPrefs({ speed: s })}>{s === 1 ? "Normal" : `${s}×`}</MenuOption>)}
              </>
            )}
            {menu.page === "subtitles" && (
              <>
                <MenuHeader title="Subtitles" onBack={menu.from ? () => openPage("root", true) : undefined} />
                {subtitles.length > 0 && <MenuRow icon={<SlidersIcon className="h-4 w-4" />} label="Style" onClick={() => openPage("style")} />}
                <MenuOption selected={!subtitle} onClick={() => setSubtitle("off")}>Off</MenuOption>
                {subtitles.map((s) => <MenuOption key={s.id} selected={subtitle?.id === s.id} onClick={() => setSubtitle(s.id)}>{s.label}</MenuOption>)}
                {!subtitles.length && <p className="px-3 py-2 text-xs leading-relaxed text-zinc-500">{track === "sub" ? "Subtitles are part of the picture on this track." : "This server has no subtitle files."}</p>}
              </>
            )}
            {menu.page === "style" && (
              <>
                <MenuHeader title="Subtitle style" onBack={() => openPage("subtitles", true)} />
                <MenuChoice label="Size" value={prefs.style.size} onChange={(size) => setPrefs({ style: { ...prefs.style, size } })} options={[{ value: 0.8, label: "S" }, { value: 1, label: "M" }, { value: 1.25, label: "L" }, { value: 1.5, label: "XL" }]} />
                <MenuChoice label="Background" value={prefs.style.background} onChange={(background) => setPrefs({ style: { ...prefs.style, background } })} options={[{ value: "shadow", label: "None" }, { value: "glass", label: "Glass" }, { value: "solid", label: "Solid" }]} />
                <MenuChoice label="Color" value={prefs.style.color} onChange={(color) => setPrefs({ style: { ...prefs.style, color } })} options={[{ value: "white", label: "White" }, { value: "yellow", label: "Yellow" }]} />
                <MenuChoice label="Position" value={prefs.style.lift} onChange={(lift) => setPrefs({ style: { ...prefs.style, lift } })} options={[{ value: 0, label: "Low" }, { value: 5, label: "Mid" }, { value: 11, label: "High" }]} />
                <button type="button" onClick={() => setPrefs({ style: DEFAULT_STYLE })} className="w-full px-3 py-2 text-left text-xs font-semibold text-zinc-400 hover:text-white">Reset</button>
              </>
            )}
            {menu.page === "audio" && (
              <>
                <MenuHeader title="Audio" onBack={() => openPage("root", true)} />
                {tracks.map((t) => <MenuOption key={t.id} selected={t.id === track} onClick={() => props.onTrack(t.id)}>{TRACK_LABEL[t.id]}</MenuOption>)}
                {audio.list.length > 1 && (
                  <>
                    <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-widest text-zinc-500">Language on this server</p>
                    {audio.list.map((a) => <MenuOption key={a.key} selected={a.index === audio.active} onClick={() => setAudioTrack(a.index)}>{a.key}</MenuOption>)}
                  </>
                )}
              </>
            )}
            {menu.page === "server" && (
              <>
                <MenuHeader title="Playback server" onBack={() => openPage("root", true)} />
                {sources.map((s) => (
                  <MenuOption key={s.id} selected={s.id === source?.id} hint={props.failedIds.includes(s.id) ? "Not responding" : s.provider} onClick={() => { props.onSource(s.id); setMenu(null); }} badge={<span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/[0.06] text-sm text-red-300">{s.kanji}</span>}>{s.name}</MenuOption>
                ))}
              </>
            )}
            {menu.page === "shortcuts" && (
              <>
                <MenuHeader title="Keyboard shortcuts" onBack={menu.from ? () => openPage("root", true) : undefined} />
                <dl className="space-y-1.5 px-3 pb-2">
                  {SHORTCUTS.filter(([keys]) => !movie || !EPISODE_KEYS.has(keys)).map(([keys, what]) => (
                    <div key={keys} className="flex items-center justify-between gap-3 text-xs">
                      <dt className="text-zinc-400">{what}</dt>
                      <dd className="rounded-md bg-white/[0.08] px-1.5 py-0.5 font-semibold text-zinc-200">{keys}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
          </MenuPanel>
        )}

        {drawer && (
          <>
            <div aria-hidden onClick={() => setDrawer(false)} className="absolute inset-0 z-40 bg-black/40 animate-sheet-fade-in" />
            <aside aria-label="Episodes" className="player-drawer absolute inset-y-0 right-0 z-50 flex w-[min(24rem,90%)] flex-col border-l border-white/10 bg-zinc-950/90 backdrop-blur-2xl">
              <div className="flex items-center justify-between px-4 py-3">
                <p className="text-sm font-bold text-white">Episodes</p>
                <button type="button" aria-label="Close episodes" onClick={() => setDrawer(false)} className="player-button"><CloseIcon /></button>
              </div>
              <EpisodeRail animeKey={anime.key} episodes={episodes} current={episode.number} fallbackImage={anime.bannerUrl ?? anime.coverUrl} onSelect={(n) => { setDrawer(false); goTo(n); }} className="min-h-0 flex-1 px-2 pb-3" />
            </aside>
          </>
        )}
      </div>
    </div>
  );
}

/** Best level at or below the wanted height, else the smallest there is. */
function pickLevel(levels: Level[], height: number): number {
  return (levels.find((l) => l.height <= height) ?? levels[levels.length - 1])?.index ?? -1;
}

const RESOLUTION: Record<number, string> = { 1440: "2K", 2160: "4K" };

function upscaleLabel(supported: boolean, pref: PlayerPrefs["upscale"], status: UpscaleStatus) {
  if (!supported) return "Not available";
  if (pref === "off") return "Off";
  if (status.state === "error") return "Not running";
  if (status.state === "on") return `${tierLabel(status.tier)} · ${RESOLUTION[status.target]}`;
  return pref === "auto" ? "Auto" : tierLabel(pref);
}

function upscaleNote(status: UpscaleStatus) {
  if (status.state === "on") return `Now showing ${status.from}p in ${RESOLUTION[status.target]} with ${tierLabel(status.tier)}.`;
  if (status.state === "loading") return "Getting ready. This takes longer the first time.";
  if (status.state === "sharp") return "This video already has enough detail for that size.";
  if (status.state === "error") return status.message;
  return "Runs on your own graphics chip and uses more battery.";
}

function Subtitles({ cues, prefs, raised }: { cues: CueLine[]; prefs: PlayerPrefs; raised: boolean }) {
  const { style } = prefs;
  const group = (lines: CueLine[], className: string, bottom?: string) => lines.length > 0 && (
    <div
      className={`absolute inset-x-0 flex flex-col items-center gap-[0.15em] text-center transition-[bottom] duration-300 ease-out ${className}`}
      style={{ "--sub-size": style.size, bottom, color: style.color === "yellow" ? "#fde047" : "#fff" } as React.CSSProperties}
    >
      {/* The markup comes from the browser's WebVTT parser, which only emits basic formatting tags. */}
      {lines.map((line) => <span key={line.html} data-background={style.background} dangerouslySetInnerHTML={{ __html: line.html }} />)}
    </div>
  );
  return (
    <div className="player-subtitles [--controls:4.25rem] sm:[--controls:6rem] pointer-events-none absolute inset-0 z-10">
      {group(cues.filter((c) => c.top), "top-[6%]")}
      {group(cues.filter((c) => !c.top), "", raised ? `max(${5 + style.lift}%, var(--controls))` : `${5 + style.lift}%`)}
    </div>
  );
}

function UpNext({ next, image, auto, onPlay, onReplay }: { next: EpisodeInfo; image?: string | null; auto: boolean; onPlay: () => void; onReplay: () => void }) {
  const [cancelled, setCancelled] = useState(false);
  const counting = auto && !cancelled;
  const fire = useEffectEvent(onPlay);
  useEffect(() => {
    if (!counting) return;
    const id = window.setTimeout(() => fire(), UP_NEXT_SECONDS * 1000);
    return () => window.clearTimeout(id);
  }, [counting]);
  return (
    <div className="player-toast absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-4">
      <div className="flex w-full max-w-lg items-center gap-4 sm:gap-6">
        <button type="button" onClick={onPlay} aria-label={`Play episode ${next.number}`} className={`group relative aspect-video w-36 shrink-0 overflow-hidden rounded-xl bg-zinc-800 ring-1 ring-white/20 sm:w-56 ${focusRing}`}>
          {image && <Image src={image} alt="" fill sizes="224px" referrerPolicy="no-referrer" className="object-cover transition duration-500 group-hover:scale-105" />}
          <span className="absolute inset-0 flex items-center justify-center bg-black/30">
            <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-zinc-950/70 text-white">
              <PlayIcon className="h-5 w-5" />
              {counting && (
                <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden>
                  <circle cx="18" cy="18" r="16.5" pathLength={100} fill="none" stroke="var(--color-red-500)" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="100" style={{ animation: `countdown ${UP_NEXT_SECONDS}s linear reverse both` }} />
                </svg>
              )}
            </span>
          </span>
        </button>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-zinc-400">Up next · E{next.number}</p>
          <p className="mt-1 line-clamp-2 text-base font-extrabold leading-snug text-white sm:text-xl">{next.title || `Episode ${next.number}`}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={onPlay} className={`rounded-lg bg-white px-4 py-2 text-xs font-bold text-zinc-950 transition-colors hover:bg-white/80 ${focusRing}`}>Play now</button>
            <button type="button" onClick={counting ? () => setCancelled(true) : onReplay} className={`rounded-lg border border-white/15 bg-zinc-800/60 px-4 py-2 text-xs font-semibold text-zinc-100 transition-colors hover:bg-zinc-700/60 ${focusRing}`}>
              {counting ? "Cancel" : "Watch again"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
