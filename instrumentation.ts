export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Readable file:line stacks for the AniList usage log (lib/anilist.ts).
    process.setSourceMapsEnabled?.(true);
    const { installAtsuFetch } = await import("./lib/atsu-fetch");
    installAtsuFetch();
  }
}
