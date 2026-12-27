import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { ImageResponse } from "next/og";
import { TtlCache } from "@/lib/ttl-cache";
import { drawArt } from "./art";
import { loadCard, type Art, type Card } from "./data";
import { clip, fitTitle, TRACKING } from "./fit";
import type { ShareTarget } from "./target";

const read = (...path: string[]) => readFile(join(process.cwd(), ...path));

let assets: Promise<{ black: Buffer; semi: Buffer; logo: string }> | undefined;
function loadAssets() {
  assets ??= (async () => {
    const [black, semi, logo] = await Promise.all([
      read("lib", "share", "fonts", "Geist-Black.ttf"), read("lib", "share", "fonts", "Geist-SemiBold.ttf"), read("public", "logo-v2.png"),
    ]);
    const small = await sharp(logo).resize(128, 128, { fit: "contain", background: "#101014" }).flatten({ background: "#101014" }).png().toBuffer();
    return { black, semi, logo: `data:image/png;base64,${small.toString("base64")}` };
  })();
  assets.catch(() => { assets = undefined; });
  return assets;
}

/** How wide the text may get before it meets the picture. */
const ROOM: Record<Art["kind"], number> = {
  poster: 590, portrait: 535, stack: 510, cast: 545, open: 530, panels: 465, play: 540, wide: 640,
};

async function renderText(card: Card): Promise<Buffer> {
  const { black, semi, logo } = await loadAssets();
  const ink = card.theme === "white" ? "#101013" : "#faf8f3";
  const accent = { black: "#fa393e", white: "#dd202c", red: "#ffffff" }[card.theme];
  const room = ROOM[card.art.kind];
  const { size, lines } = fitTitle(card.title, room);
  const response = new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", color: ink, fontFamily: "Geist" }}>
      <div style={{ position: "absolute", left: 68, top: 52, display: "flex", alignItems: "center", fontSize: 43, letterSpacing: -2, fontWeight: 900 }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- drawn into an image, not a page */}
        <img src={logo} alt="" width={64} height={64} style={{ borderRadius: 32, marginRight: 14 }} />
        Hana
      </div>
      <div style={{ position: "absolute", left: 68, top: 122, bottom: 88, display: "flex", flexDirection: "column", justifyContent: "center" }}>
        <div style={{ display: "flex", alignItems: "center", fontSize: 22, letterSpacing: 3.4, fontWeight: 900, whiteSpace: "nowrap" }}>
          <div style={{ width: 44, height: 6, marginRight: 15, backgroundColor: accent }} />
          {/* Its letters are spaced out, the measured headline is tight. */}
          {clip(card.tag.toUpperCase(), (room - 59) / 27)}
        </div>
        <div style={{ display: "flex", flexDirection: "column", margin: `${size > 80 ? 22 : 18}px 0 ${size > 80 ? 24 : 20}px ${-size * 0.04}px`, fontSize: size, lineHeight: size > 80 ? 0.92 : 1, letterSpacing: size * TRACKING, fontWeight: 900 }}>
          {lines.map((line, i) => <div key={i} style={{ display: "flex", whiteSpace: "nowrap" }}>{line}</div>)}
        </div>
        <div style={{ display: "flex", fontSize: 33, letterSpacing: -1, fontWeight: 600, opacity: 0.88, whiteSpace: "nowrap" }}>
          {clip(card.sub, room / 33)}
        </div>
      </div>
      <div style={{ position: "absolute", left: 68, bottom: 45, display: "flex", alignItems: "center", fontSize: 21, letterSpacing: 0.7, fontWeight: 600 }}>
        <svg width="34" height="16" viewBox="0 0 34 16" style={{ marginRight: 12 }}>
          <path d="M7 0h6L6 16H0ZM17 0h6l-7 16h-6ZM27 0h6l-7 16h-6Z" fill={accent} />
        </svg>
        hanamanga.online
      </div>
    </div>,
    {
      width: 1200, height: 630,
      fonts: [
        { name: "Geist", data: new Uint8Array(black).buffer, weight: 900, style: "normal" },
        { name: "Geist", data: new Uint8Array(semi).buffer, weight: 600, style: "normal" },
      ],
    },
  );
  return Buffer.from(await response.arrayBuffer());
}

const HOUR = 3_600_000;
// Roughly 150 kB each. Apps ask for a new link's image several times at once.
const ready = new TtlCache<{ expires: number; image: Buffer }>(120);
const drawing = new Map<string, Promise<Buffer | null>>();

/** The finished JPEG of a link's card, or null when nothing matches the link. */
export function renderShareCard(target: ShareTarget): Promise<Buffer | null> {
  const key = JSON.stringify(target);
  const hit = ready.get(key);
  if (hit) return Promise.resolve(hit.image);
  const running = drawing.get(key);
  if (running) return running;
  const job = (async () => {
    const card = await loadCard(target);
    if (!card) return null;
    const [art, text] = await Promise.all([drawArt(card.art, card.theme), renderText(card)]);
    const image = await sharp(art).composite([{ input: text }]).removeAlpha()
      .jpeg({ quality: 88, chromaSubsampling: "4:4:4" }).toBuffer();
    ready.set(key, { image, expires: Date.now() + 6 * HOUR });
    return image;
  })().finally(() => drawing.delete(key));
  drawing.set(key, job);
  return job;
}
