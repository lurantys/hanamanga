/** CSS linear() easing for a damped spring; bounce 0 settles without overshoot. */
function spring(bounce: number): string {
  const damping = 1 - bounce;
  const speed = 7 / damping;
  const wave = speed * Math.sqrt(Math.max(1e-6, 1 - damping * damping));
  const points = Array.from({ length: 41 }, (_, i) => {
    const t = i / 40;
    const value = 1 - Math.exp(-damping * speed * t) * (Math.cos(wave * t) + ((damping * speed) / wave) * Math.sin(wave * t));
    return (i === 40 ? 1 : value).toFixed(4);
  });
  return `linear(${points.join(",")})`;
}

const DURATION = 720;
const SHAPE = spring(0.22);
const BOUNCY = spring(0.42);
const running = new WeakMap<HTMLElement, Animation[]>();

/**
 * Turns the header from a floating pill into the full-width bar, or back.
 * It reads the shape on screen first, so changing direction halfway is smooth.
 */
export function morphHeader(island: HTMLElement, shape: string) {
  if (island.dataset.shape === shape) return;
  const read = () => {
    const { width, height, top } = island.getBoundingClientRect();
    const { paddingLeft, paddingRight, borderRadius } = getComputedStyle(island);
    // A pill's radius is "infinite"; animate from the radius it really shows.
    return { width, height, top, paddingLeft, paddingRight, radius: Math.min(parseFloat(borderRadius) || 0, height / 2) };
  };
  const from = read();
  running.get(island)?.forEach((animation) => animation.cancel());
  island.dataset.shape = shape;
  if (!from.width || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const to = read();

  running.set(island, [
    island.animate(
      [from, to].map((s) => ({ width: `${s.width}px`, paddingLeft: s.paddingLeft, paddingRight: s.paddingRight })),
      { duration: DURATION, easing: SHAPE },
    ),
    island.animate(
      [{ height: `${from.height}px`, translate: `0 ${from.top - to.top}px` }, { height: `${to.height}px`, translate: "0 0" }],
      { duration: DURATION, easing: BOUNCY },
    ),
    // Stays a round bubble until it nearly touches the edges, and is round again as soon as it leaves them.
    island.animate(
      shape === "bar"
        ? [{ borderRadius: `${from.radius}px` }, { borderRadius: `${from.radius}px`, offset: 0.2 }, { borderRadius: `${to.radius}px`, offset: 0.46 }, { borderRadius: `${to.radius}px` }]
        : [{ borderRadius: `${from.radius}px` }, { borderRadius: `${to.radius}px`, offset: 0.14 }, { borderRadius: `${to.radius}px` }],
      { duration: DURATION, easing: "linear" },
    ),
    // A quick squash as it lets go, like a drop of water.
    island.animate(
      shape === "bar"
        ? [{ scale: "1 1" }, { scale: "1 1.1", offset: 0.16 }, { scale: "1 0.97", offset: 0.42 }, { scale: "1 1" }]
        : [{ scale: "1 1" }, { scale: "0.97 1.08", offset: 0.3 }, { scale: "1.025 0.97", offset: 0.55 }, { scale: "0.995 1.01", offset: 0.78 }, { scale: "1 1" }],
      { duration: DURATION, easing: "ease-in-out" },
    ),
  ]);
}
