import { useSyncExternalStore } from "react";

function subscribe(update: () => void) {
  window.addEventListener("popstate", update);
  window.addEventListener("library-filter", update);
  return () => {
    window.removeEventListener("popstate", update);
    window.removeEventListener("library-filter", update);
  };
}

export function useLibraryFilter<T extends string>(options: readonly { key: T }[]) {
  const requested = useSyncExternalStore(
    subscribe,
    () => new URLSearchParams(window.location.search).get("filter"),
    () => null,
  );
  const filter = options.find(({ key }) => key === requested)?.key ?? options[0].key;
  function setFilter(key: T) {
    const url = new URL(window.location.href);
    if (key === "all") url.searchParams.delete("filter");
    else url.searchParams.set("filter", key);
    window.history.replaceState(null, "", url);
    window.dispatchEvent(new Event("library-filter"));
  }
  return [filter, setFilter] as const;
}
