import { flushSync } from "react-dom";

let active: ViewTransition | undefined;

// Give only nearby cards individual snapshots. Stable DOM nodes slide to
// their next positions, while removed nodes keep a snapshot for the exit.
export function changeCollection(change: () => void) {
  if (
    !document.startViewTransition ||
    !CSS.supports("view-transition-name", "match-element") ||
    matchMedia("(prefers-reduced-motion: reduce)").matches ||
    active
  ) {
    change();
    return;
  }

  const items = new Set<HTMLElement>();
  function capture() {
    const nearby = Array.from(document.querySelectorAll<HTMLElement>("[data-collection-item]"))
      .filter((item) => {
        const rect = item.getBoundingClientRect();
        return rect.width && rect.right > -200 && rect.left < innerWidth + 200 &&
          rect.bottom > -100 && rect.top < innerHeight + 100;
      });
    for (const item of nearby) {
      items.add(item);
      item.style.viewTransitionName = "match-element";
    }
  }

  capture();
  document.documentElement.dataset.collectionMotion = "";
  const transition = document.startViewTransition(() => {
    flushSync(change);
    capture();
  });
  active = transition;
  const cleanup = () => {
    for (const item of items) item.style.removeProperty("view-transition-name");
    delete document.documentElement.dataset.collectionMotion;
    active = undefined;
  };
  transition.finished.then(cleanup, cleanup);
}

/** Saving from a card only moves cards on the home and library pages. */
export function changeSaved(change: () => void) {
  if (/^\/(anime\/?)?(library\/?)?$/.test(location.pathname)) changeCollection(change);
  else change();
}
