import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** False on the server and for the first client render, when local data is not readable yet. */
export const useHydrated = () => useSyncExternalStore(subscribe, () => true, () => false);
