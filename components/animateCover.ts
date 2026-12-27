import { reducedMotion, springEasing } from "./motion";

const DETAILS = /^\/(manga|anime)\/[^/]+\/?$/;
const NOT_DETAILS = /^\/anime\/(browse|search|library|unlock)/;

/** Copies the decoded pixels, so no image is requested again and the outgoing route isn't kept alive. */
function snapshot(image: HTMLImageElement): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;
  const scale = Math.min(1, 1280 / image.naturalWidth);
  canvas.width = image.naturalWidth * scale;
  canvas.height = image.naturalHeight * scale;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  canvas.style.cssText = "display:block;width:100%;height:100%;object-fit:cover";
  return canvas;
}

/**
 * Carries what was clicked into the next page: a cover into the details page's
 * cover, an episode still (or just the button) into the player.
 * Must run before the outgoing page unmounts.
 */
export function animateCover(anchor: HTMLAnchorElement, path: string) {
  if (reducedMotion()) return;
  const toPlayer = path.startsWith("/watch/");
  if (!toPlayer && (!DETAILS.test(path) || NOT_DETAILS.test(path))) return;

  const image = anchor.querySelector("img");
  const pixels = image?.complete && image.naturalWidth ? snapshot(image) : null;
  const source = pixels && image ? image : anchor;
  const from = source.getBoundingClientRect();
  if (!from.width || from.bottom <= 0 || from.top >= innerHeight) return;
  if (!toPlayer && (!pixels || from.width >= from.height)) return;

  const piece = document.createElement("div");
  piece.setAttribute("aria-hidden", "true");
  piece.style.cssText = "position:fixed;pointer-events:none;z-index:104;overflow:hidden;transform-origin:top left;background:#000";
  if (pixels) piece.append(pixels);
  const color = getComputedStyle(anchor).backgroundColor;

  const events = new AbortController();
  const timeout = window.setTimeout(cancel, 3000);
  function cancel() {
    if (events.signal.aborted) return;
    clearTimeout(timeout);
    cancelAnimationFrame(frame);
    events.abort();
    piece.remove();
    document.documentElement.removeAttribute("data-moving-cover");
  }
  for (const event of ["wheel", "touchmove", "resize", "popstate", "pagehide"]) {
    window.addEventListener(event, cancel, { signal: events.signal });
  }

  // The fixed navigation skeleton and streamed page share the same slots.
  const frame = requestAnimationFrame(() => {
    const slots = Array.from(document.querySelectorAll<HTMLElement>(toPlayer ? "[data-player-slot]" : "[data-cover-slot]"));
    const slot = slots.reverse().find(element => element.offsetWidth);
    if (!slot) return cancel();
    const to = slot.getBoundingClientRect();
    const radius = parseFloat(getComputedStyle(slot).borderTopLeftRadius) || 0;
    Object.assign(piece.style, {
      left: to.left + "px", top: to.top + "px",
      width: to.width + "px", height: to.height + "px",
      borderRadius: radius + "px",
    });
    // Scaled evenly, so nothing is distorted; the clip gives it the shape it starts from.
    const scale = Math.max(from.width / to.width, from.height / to.height);
    const insetX = Math.max(0, (to.width - from.width / scale) / 2);
    const insetY = Math.max(0, (to.height - from.height / scale) / 2);
    const x = from.left - to.left - insetX * scale;
    const y = from.top - to.top - insetY * scale;
    const start: Keyframe = { transform: `translate(${x}px, ${y}px) scale(${scale})` };
    const end: Keyframe = { transform: "none" };
    if (insetX > 1 || insetY > 1) {
      start.clipPath = `inset(${insetY}px ${insetX}px round ${12 / scale}px)`;
      end.clipPath = `inset(0px 0px round ${radius}px)`;
    } else {
      piece.style.boxShadow = "0 16px 36px #0006";
    }
    document.body.append(piece);
    document.documentElement.setAttribute("data-moving-cover", "");
    if (toPlayer) {
      // The player shows the still dimmed until the video starts.
      if (pixels) pixels.animate([{ opacity: 1 }, { opacity: 0.45 }], { duration: 480, fill: "forwards" });
      else {
        // Only a button: it opens up and clears, showing the player behind it.
        piece.animate([{ backgroundColor: color }, { backgroundColor: "#000" }], { duration: 220, easing: "ease-out" });
        piece.animate([{ opacity: 1 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration: 520, fill: "forwards" });
      }
    }
    const flight = piece.animate([start, end], { duration: toPlayer ? 620 : 560, easing: springEasing("--spring") });
    flight.onfinish = () => {
      if (events.signal.aborted) return;
      document.documentElement.removeAttribute("data-moving-cover");
      if (!pixels) return cancel();
      piece.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: "forwards" }).onfinish = cancel;
    };
  });
  return cancel;
}
