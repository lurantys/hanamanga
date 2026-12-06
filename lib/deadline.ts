export class DeadlineError extends Error {
  constructor(label: string, ms: number) {
    super(`${label} did not finish within ${ms}ms`);
    this.name = "DeadlineError";
  }
}

/**
 * Settle within `ms` no matter what the wrapped work does.
 *
 * Manga pages are ISR: Next.js makes every request for a path wait on the one
 * in-flight render. If a provider call never settles, that page hangs for every
 * visitor until the process restarts (seen 2026-12-06 on Yotsuba&!, which hung
 * for over 3 minutes while a fresh process served it in 0.5s). Fetch timeouts
 * alone did not prevent it, so page-level provider calls get a hard deadline.
 */
export function withDeadline<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DeadlineError(label, ms)), ms);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}
