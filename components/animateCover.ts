// Capture before a search result unmounts. Painting the decoded pixels avoids
// requesting another image or keeping the outgoing route alive.
export function animateCover(anchor: HTMLAnchorElement, path: string) {
  if (!/^\/(manga|anime)\/[^/]+\/?$/.test(path) || /^\/anime\/(browse|search|library|unlock)/.test(path) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const image = anchor.querySelector("img");
  if (!image?.complete || !image.naturalWidth) return;
  const from = image.getBoundingClientRect();
  if (!from.width || from.width >= from.height || from.bottom <= 0 || from.top >= innerHeight) return;

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return;
  canvas.width = 480;
  canvas.height = 720;
  const scale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:fixed;pointer-events:none;z-index:110;transform-origin:top left;border-radius:13px;box-shadow:0 16px 36px #0006";

  const events = new AbortController();
  const timeout = window.setTimeout(cancel, 3000);
  function cancel() {
    if (events.signal.aborted) return;
    clearTimeout(timeout);
    cancelAnimationFrame(frame);
    events.abort();
    canvas.remove();
    document.documentElement.removeAttribute("data-moving-cover");
  }
  for (const event of ["wheel", "touchmove", "resize", "popstate", "pagehide"]) {
    window.addEventListener(event, cancel, { signal: events.signal });
  }

  // The fixed navigation skeleton and streamed details share the same slots.
  const frame = requestAnimationFrame(() => {
    const slots = Array.from(document.querySelectorAll<HTMLElement>("[data-cover-slot]"));
    const slot = slots.reverse().find(element => element.offsetWidth);
    if (!slot) return cancel();
    const to = slot.getBoundingClientRect();
    Object.assign(canvas.style, {
      left: to.left + "px", top: to.top + "px",
      width: to.width + "px", height: to.height + "px",
    });
    document.body.append(canvas);
    document.documentElement.setAttribute("data-moving-cover", "");
    const flight = canvas.animate([
      { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
      { transform: "none" },
    ], { duration: 420, easing: "cubic-bezier(.22,.75,.18,1)" });
    flight.onfinish = () => {
      if (events.signal.aborted) return;
      document.documentElement.removeAttribute("data-moving-cover");
      canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: "forwards" }).onfinish = cancel;
    };
  });
  return cancel;
}
