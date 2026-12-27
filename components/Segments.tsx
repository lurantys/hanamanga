"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { reducedMotion, springEasing } from "./motion";

type Box = { left: number; top: number; width: number; height: number };

const ACTIVE = ":scope > :is([aria-pressed='true'], [aria-current])";
const DURATION = 520;
/** Where the pill was when a link left the page, for the control that replaces this one. */
const departed = new Map<string, { box: Box; at: number }>();

/**
 * Row of options with one pill that slides to the selected one, marked by
 * aria-pressed or aria-current. Options that are links reload the control:
 * give it an `id` so the pill continues from where it was.
 */
export function Segments({ id, className = "", children }: { id?: string; className?: string; children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const boxRef = useRef<Box | null>(null);

  // Every render may have changed the selected option.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const pill = pillRef.current;
    if (!root || !pill) return;
    const place = (animate: boolean) => {
      const active = root.querySelector<HTMLElement>(ACTIVE);
      // Before measuring, or the option's own background would be seen fading out.
      root.toggleAttribute("data-ready", Boolean(active));
      if (!active?.offsetWidth) { boxRef.current = null; return; }
      const to = { left: active.offsetLeft, top: active.offsetTop, width: active.offsetWidth, height: active.offsetHeight };
      const last = boxRef.current;
      if (last && last.left === to.left && last.top === to.top && last.width === to.width && last.height === to.height) return;

      let from = last;
      if (last && pill.getAnimations().length) {
        // Changed its mind halfway: carry on from what is on screen.
        const { left, top, width, height } = getComputedStyle(pill);
        from = { left: parseFloat(left), top: parseFloat(top), width: parseFloat(width), height: parseFloat(height) };
      } else if (!last && id) {
        const start = departed.get(id);
        departed.delete(id);
        if (start && performance.now() - start.at < 5000) from = start.box;
      }
      boxRef.current = to;
      pill.getAnimations().forEach((animation) => animation.cancel());
      const css = (box: Box) => ({ left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
      Object.assign(pill.style, css(to));
      if (!animate || !from || reducedMotion()) return;
      pill.animate([css(from), css(to)], { duration: DURATION, easing: springEasing("--spring") });
      // Stretches thin while it travels and plumps up as it lands.
      pill.animate(
        [{ scale: "1 1" }, { scale: "1.06 .84", offset: 0.18 }, { scale: ".98 1.05", offset: 0.5 }, { scale: "1 1" }],
        { duration: DURATION, easing: "ease-in-out" },
      );
    };
    place(true);
    const observer = new ResizeObserver(() => place(false));
    observer.observe(root);
    return () => observer.disconnect();
  });

  return (
    <div
      ref={rootRef}
      className={`segments ${className}`}
      onClick={() => { if (id && boxRef.current) departed.set(id, { box: boxRef.current, at: performance.now() }); }}
    >
      <span ref={pillRef} aria-hidden className="segments-pill" />
      {children}
    </div>
  );
}
