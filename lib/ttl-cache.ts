/**
 * Bounded in-memory cache for short-lived upstream responses.
 *
 * Drop-in for the `Map<string, { expires, ... }>` caches the provider modules
 * used: those deleted entries only when a request failed, so every successful
 * response stayed in memory after it expired and the server grew until pm2
 * restarted it at its memory cap. This one drops expired entries and keeps at
 * most `maxEntries`, evicting the oldest first.
 */
export class TtlCache<V extends { expires: number }> {
  private readonly entries = new Map<string, V>();
  private nextSweep = 0;

  constructor(private readonly maxEntries: number) {}

  get size(): number {
    return this.entries.size;
  }

  get(key: string): V | undefined {
    const entry = this.entries.get(key);
    if (entry && entry.expires <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  set(key: string, value: V): this {
    // Re-insert so iteration order tracks recency of writes.
    this.entries.delete(key);
    this.entries.set(key, value);
    const now = Date.now();
    if (now >= this.nextSweep) {
      this.nextSweep = now + 30_000;
      for (const [entryKey, entry] of this.entries) {
        if (entry.expires <= now) this.entries.delete(entryKey);
      }
    }
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }
    return this;
  }

  delete(key: string): boolean {
    return this.entries.delete(key);
  }
}
