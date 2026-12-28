const isDev = process.env.NODE_ENV !== "production";

/** True in a browser that has been let into the anime side (see proxy.ts). */
export const isAnimeUnlocked = () => isDev || /(^|; )hana-anime=1/.test(document.cookie ?? "");
