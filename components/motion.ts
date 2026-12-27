/** The spring curves live in globals.css, so CSS and scripts always match. */
export function springEasing(name: "--spring" | "--spring-bouncy"): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "ease-out";
}

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Ref for popovers (with the `glass-in` class). They grow out of their button
 * in CSS; when React removes one, a lifeless copy shrinks back into it.
 */
export function bubble(node: HTMLElement | null) {
  const parent = node?.parentElement;
  if (!node || !parent) return;
  return () => {
    if (!node.offsetWidth || reducedMotion()) return;
    const copy = node.cloneNode(true) as HTMLElement;
    const { scrollTop } = node;
    // Runs before React removes the node, and also on a re-attach, where nothing closed.
    queueMicrotask(() => {
      if (node.isConnected || !parent.isConnected) return;
      copy.inert = true;
      copy.ariaHidden = "true";
      copy.removeAttribute("role");
      for (const element of [copy, ...copy.querySelectorAll("[id]")]) element.removeAttribute("id");
      copy.style.animation = "none";
      copy.style.pointerEvents = "none";
      parent.append(copy);
      copy.scrollTop = scrollTop;
      const remove = () => copy.remove();
      copy.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.8)" }], { duration: 150, easing: "ease-in", fill: "forwards" })
        .finished.then(remove, remove);
    });
  };
}
