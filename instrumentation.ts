export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { installAtsuFetch } = await import("./lib/atsu-fetch");
    installAtsuFetch();
  }
}
