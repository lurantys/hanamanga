"use client";

import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { formatTime, loadThumbnails, type Chapter, type Thumbnail } from "./media";

type TimelineProps = {
  duration: number;
  time: number;
  chapters: Chapter[];
  thumbnailsUrl?: string;
  onSeek: (seconds: number) => void;
  onScrub: (active: boolean) => void;
};

const PREVIEW_WIDTH = 208;

/**
 * Progress is painted from the CSS variables --p and --b (0..1) that the
 * player writes every frame, so the bar glides without re-rendering React.
 */
export function Timeline({ duration, time, chapters, thumbnailsUrl, onSeek, onScrub }: TimelineProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const requested = useRef<string | null>(null);
  const [thumbs, setThumbs] = useState<{ url: string; list: Thumbnail[] } | null>(null);
  const [hover, setHover] = useState<{ at: number; left: number } | null>(null);
  const [drag, setDrag] = useState<number | null>(null);

  const locate = (event: ReactPointerEvent) => {
    const rect = barRef.current!.getBoundingClientRect();
    const x = Math.min(rect.width, Math.max(0, event.clientX - rect.left));
    const half = Math.min(PREVIEW_WIDTH, rect.width) / 2;
    return { at: (x / rect.width) * duration, left: Math.min(rect.width - half, Math.max(half, x)) };
  };
  const wantThumbs = () => {
    if (!thumbnailsUrl || requested.current === thumbnailsUrl) return;
    requested.current = thumbnailsUrl;
    loadThumbnails(thumbnailsUrl).then((list) => setThumbs({ url: thumbnailsUrl, list })).catch(() => {});
  };

  const shown = hover?.at ?? null;
  const thumb = shown !== null && thumbs?.url === thumbnailsUrl ? thumbs?.list.find((t) => shown >= t.start && shown < t.end) : undefined;
  const chapter = shown !== null ? chapters.find((c) => shown >= c.start && shown < c.end) : undefined;
  const scale = thumb ? PREVIEW_WIDTH / thumb.w : 1;

  return (
    <div
      ref={barRef}
      role="slider"
      tabIndex={0}
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(time)}
      aria-valuetext={`${formatTime(time)} of ${formatTime(duration)}`}
      className="player-timeline group/bar relative flex h-5 w-full cursor-pointer touch-none items-center rounded outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      style={drag !== null && duration ? ({ "--p": drag / duration } as React.CSSProperties) : undefined}
      data-dragging={drag !== null || undefined}
      onPointerEnter={wantThumbs}
      onPointerDown={(event) => {
        if (!duration || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        wantThumbs();
        const next = locate(event);
        setHover(next);
        setDrag(next.at);
        onScrub(true);
      }}
      onPointerMove={(event) => {
        if (!duration) return;
        const next = locate(event);
        setHover(next);
        if (drag !== null) setDrag(next.at);
      }}
      onPointerUp={(event) => {
        if (drag === null) return;
        onSeek(locate(event).at);
        setDrag(null);
        onScrub(false);
        if (event.pointerType !== "mouse") setHover(null);
      }}
      onPointerCancel={() => { setDrag(null); setHover(null); onScrub(false); }}
      onPointerLeave={() => { if (drag === null) setHover(null); }}
    >
      <div className="flex w-full items-center gap-[3px]">
        {(chapters.length ? chapters : [{ start: 0, end: 1, label: null }]).map((c) => {
          const total = duration || 1;
          return (
            <div
              key={c.start}
              className="timeline-chapter relative h-1 overflow-hidden rounded-full bg-white/20"
              data-active={(chapter && chapter.start === c.start) || undefined}
              style={{
                flex: `${c.end - c.start} 1 0`,
                "--s": c.start / total, "--e": (c.end - c.start) / total,
              } as React.CSSProperties}
            >
              <span className="timeline-buffer" />
              <span className="timeline-played" />
            </div>
          );
        })}
      </div>
      <span aria-hidden className="timeline-thumb" />

      {hover && (
        <div
          aria-hidden
          className="player-preview pointer-events-none absolute bottom-full mb-2 flex flex-col items-center"
          style={{ left: hover.left, width: PREVIEW_WIDTH }}
        >
          {thumb && (
            <div className="relative mb-2 overflow-hidden rounded-xl bg-zinc-900 shadow-[0_16px_40px_rgba(0,0,0,0.6)] ring-1 ring-white/20" style={{ width: PREVIEW_WIDTH, height: thumb.h * scale }}>
              {/* A sprite sheet: the frame is moved into view. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={thumb.src} alt="" className="max-w-none origin-top-left" style={{ transform: `scale(${scale}) translate(${-thumb.x}px, ${-thumb.y}px)` }} />
            </div>
          )}
          <span className="rounded-lg bg-zinc-950/85 px-2 py-1 text-xs font-bold tabular-nums text-white ring-1 ring-white/10">
            {chapter?.label && <span className="mr-1.5 font-semibold text-zinc-400">{chapter.label}</span>}
            {formatTime(hover.at)}
          </span>
        </div>
      )}
    </div>
  );
}
