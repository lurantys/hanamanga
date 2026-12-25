export function normalizeTitleKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/×/g, " x ")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .replace(/^the\s+/, "")
    .trim();
}

export function titleHits(
  query: string,
  targets: readonly (string | null | undefined)[],
): boolean {
  const q = normalizeTitleKey(query);
  if (!q) return false;

  const normalized = targets
    .filter((value): value is string => Boolean(value))
    .map(normalizeTitleKey)
    .filter(Boolean);

  if (normalized.some((target) => target === q)) return true;

  const qTokens = new Set(q.split(" ").filter((token) => token.length > 2));
  if (!qTokens.size) return false;

  for (const target of normalized) {
    const tTokens = new Set(target.split(" ").filter((token) => token.length > 2));
    if ([...qTokens].every((token) => tTokens.has(token))) return true;
    if ([...tTokens].every((token) => qTokens.has(token))) return true;
  }
  return false;
}

export function sameTitle(
  titles: readonly (string | null | undefined)[],
  candidates: readonly (string | null | undefined)[],
): boolean {
  const keys = new Set(titles.filter((title): title is string => Boolean(title))
    .map(normalizeTitleKey).filter(Boolean));
  return candidates.some((title) => Boolean(title && keys.has(normalizeTitleKey(title))));
}

/** Decode the HTML entities that appear in scraped titles and labels. */
export function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'");
}

/** Find a provider chapter by number, falling back to its normalized title. */
export function matchChapter<T extends { number: number | null; title: string | null }>(
  chapters: T[],
  number: string | null | undefined,
  title: string | null | undefined,
): T | null {
  if (number !== null && number !== undefined) {
    const target = Number(number);
    if (Number.isFinite(target)) {
      const exact = chapters.find(
        (chapter) =>
          chapter.number !== null && Math.abs(chapter.number - target) < 1e-9,
      );
      if (exact) return exact;
    }
  }
  if (title) {
    const norm = normalizeTitleKey(title);
    if (norm) {
      const byTitle = chapters.find(
        (chapter) =>
          chapter.title && normalizeTitleKey(chapter.title) === norm,
      );
      if (byTitle) return byTitle;
    }
  }
  return null;
}
