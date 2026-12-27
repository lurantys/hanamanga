/** Advance widths of Geist Black for characters 32 to 126, in hundredths of an em. */
const WIDTHS = [22,27,40,63,68,84,74,21,35,35,42,57,25,42,25,54,71,47,67,67,70,69,67,60,69,68,32,32,54,56,54,61,98,77,71,74,72,63,61,75,72,31,64,72,59,93,75,78,68,78,71,69,64,71,77,102,75,72,62,42,54,42,47,56,29,63,65,62,65,62,47,65,62,29,36,67,34,91,62,64,65,65,44,59,46,62,63,86,67,60,61,43,30,43,52];
/** The headline is set tight, in ems. */
export const TRACKING = -0.06;

function charWidth(char: string): number {
  const base = char.normalize("NFD")[0].codePointAt(0)!;
  // Anything outside Latin (kana, kanji, hangul) takes about a full em.
  const width = base >= 32 && base < 127 ? WIDTHS[base - 32] / 100 : base < 0x2e80 ? 0.72 : 1;
  return width + TRACKING;
}
export const textWidth = (text: string) => [...text].reduce((sum, char) => sum + charWidth(char), 0);

/** Splits at spaces, or anywhere for scripts written without them. */
const pieces = (text: string) =>
  text.match(/[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]|[^\s\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]+|\s+/g) ?? [];

function wrap(text: string, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const piece of pieces(text)) {
    if (line.trim() && piece.trim() && textWidth(line + piece) > max) {
      lines.push(line.trim());
      line = piece;
    } else line += piece;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

/** The biggest headline that fits: one or two big lines, or more smaller ones. */
export function fitTitle(title: string, maxWidth: number): { size: number; lines: string[] } {
  const text = title.trim().replace(/\s+/g, " ");
  for (let size = 136; size >= 48; size -= 4) {
    const allowed = size > 112 ? 1 : size > 76 ? 2 : size > 60 ? 3 : 4;
    const lines = wrap(text, maxWidth / size);
    if (lines.length <= allowed && lines.every((line) => textWidth(line) * size <= maxWidth)) return { size, lines };
  }
  // Still too long: keep four lines and cut the rest.
  const size = 48;
  const lines = wrap(text, maxWidth / size);
  const kept = lines.slice(0, 4).map((line) => clip(line, maxWidth / size));
  if (lines.length > 4) kept[3] = clip(`${kept[3].replace(/…$/, "")}…`, maxWidth / size);
  return { size, lines: kept };
}

/** Shortens text to a width in ems. */
export function clip(text: string, max: number): string {
  if (textWidth(text) <= max) return text;
  let out = [...text.replace(/…$/, "")];
  while (out.length > 1 && textWidth(`${out.join("")}…`) > max) out = out.slice(0, -1);
  return `${out.join("").trimEnd()}…`;
}
