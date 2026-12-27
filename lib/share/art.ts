import sharp from "sharp";
import { upstreamCoverUrl } from "@/lib/cover-proxy";
import type { Art } from "./data";

const W = 1200;
const H = 630;
const RED = "#e52330";

type Crop = { x?: number; y?: number; gray?: boolean; blur?: number };
type Loaded = { bytes: Buffer; width: number; height: number };

async function load(url: string): Promise<Loaded> {
  const res = await fetch(upstreamCoverUrl(url) ?? url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Artwork returned ${res.status}`);
  const { data, info } = await sharp(Buffer.from(await res.arrayBuffer())).rotate().flatten({ background: "#111" })
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 92 })
    .toBuffer({ resolveWithObject: true });
  return { bytes: data, width: info.width, height: info.height };
}

/** Like CSS object-fit: cover with an object-position of x and y (0 to 1). */
async function crop({ bytes, width, height }: Loaded, w: number, h: number, { x = 0.5, y = 0.5, gray, blur }: Crop = {}) {
  const scale = Math.max(w / width, h / height);
  const rw = Math.max(w, Math.round(width * scale));
  const rh = Math.max(h, Math.round(height * scale));
  // Two steps: sharp applies one resize and one crop per pipeline, in that order.
  let image = sharp(bytes).resize(rw, rh, { fit: "fill" })
    .extract({ left: Math.round((rw - w) * x), top: Math.round((rh - h) * y), width: w, height: h });
  if (gray) image = image.grayscale().linear(1.18, -20);
  if (blur) image = image.blur(blur);
  return `data:image/jpeg;base64,${(await image.jpeg({ quality: 88 }).toBuffer()).toString("base64")}`;
}

let clips = 0;
type Frame = { r?: number; rotate?: number; border?: number; color?: string; shadow?: boolean };
/** A picture with a border, rounded corners, a tilt and a shadow. */
function picture(src: string, x: number, y: number, w: number, h: number, f: Frame = {}) {
  const { r = 0, rotate = 0, border = 0, color = "#fff", shadow } = f;
  const id = `c${clips++}`;
  const b = border;
  return `<g${rotate ? ` transform="rotate(${rotate} ${x + w / 2} ${y + h / 2})"` : ""}>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color}"${shadow ? ' filter="url(#shadow)"' : ""}/>
    <clipPath id="${id}"><rect x="${x + b}" y="${y + b}" width="${w - 2 * b}" height="${h - 2 * b}" rx="${Math.max(0, r - b)}"/></clipPath>
    <image href="${src}" x="${x + b}" y="${y + b}" width="${w - 2 * b}" height="${h - 2 * b}" clip-path="url(#${id})"/></g>`;
}

const dots = (color: string) => `<rect width="${W}" height="${H}" fill="url(#dots)" color="${color}" mask="url(#dotfade)" opacity=".24"/>`;
const disc = (color = RED) => `<circle cx="888" cy="318" r="269" fill="${color}"/>`;
const play = (x: number, y: number, r: number) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="#e92330" stroke="#fff" stroke-width="5"/>
   <path d="M${x - r * 0.25} ${y - r * 0.44}v${0.88 * r}l${0.74 * r} -${0.44 * r}Z" fill="#fff"/>`;

/** A darkened full-size picture that keeps the text side readable. */
async function backdrop(image: Loaded, options: Crop = {}) {
  // Covers and small banners would look coarse this large: soften them.
  const soft = image.width < image.height ? 14 : image.width < 700 ? 3 : 0;
  return `<image href="${await crop(image, W, H, { blur: soft, ...options })}" width="${W}" height="${H}"/>
    <rect width="${W}" height="${H}" fill="url(#side)"/><rect width="${W}" height="${H}" fill="url(#floor)"/>`;
}

async function draw(art: Art, ink: string, theme: string): Promise<string> {
  switch (art.kind) {
    case "poster": {
      const cover = await load(art.cover);
      const back = art.backdrop === art.cover ? cover : await load(art.backdrop).catch(() => cover);
      return await backdrop(back)
        + `<rect x="706" y="65" width="362" height="516" fill="${RED}" transform="rotate(7 887 323)"/>`
        + picture(await crop(cover, 355, 508), 706, 57, 363, 516, { border: 4, r: 5, rotate: -4, shadow: true });
    }
    case "portrait": {
      const face = await load(art.face);
      const back = await load(art.backdrop).catch(() => face);
      return await backdrop(back) + dots(ink) + disc()
        + picture(await crop(face, 480, 480, { y: 0.24 }), 641, 71, 494, 494, { border: 7, r: 247, color: "#101014" })
        + (art.play ? play(720, 494, 57) : "");
    }
    case "wide":
      return backdrop(await load(art.backdrop), { x: 0.6, y: 0.3 });
    case "play":
      return await backdrop(await load(art.backdrop), { x: 0.6, y: 0.39 }) + play(700, 315, 68)
        + `<rect x="68" y="602" width="1064" height="5" fill="#fff" opacity=".38"/><rect x="68" y="602" width="340" height="5" fill="#f42d39"/>`;
    case "panels": {
      const slant = (x: number, y: number) => `${x - Math.tan(Math.PI / 18) * (y - 337)},${y}`;
      const strips = await Promise.all(art.images.map(async (url, i) => {
        const top = 232 * i - 28;
        const left = i === 1 ? 559 : 601;
        const shape = (from: number) => [slant(from, top), slant(1330, top), slant(1330, top + 219), slant(from, top + 219)].join(" ");
        const src = await crop(await load(url), 700, 219, { gray: i !== 1 });
        return `<polygon points="${shape(left)}" fill="${i === 1 ? "#ee2432" : "#fff"}"/>
          <clipPath id="p${i}"><polygon points="${shape(left + 9)}"/></clipPath>
          <g clip-path="url(#p${i})"><image href="${src}" x="${i === 1 ? 515 : 550}" y="${top}" width="700" height="219"/></g>`;
      }));
      return dots(ink) + strips.join("");
    }
    case "stack": {
      const spots = [[602, 123, 297, 426, -15], [834, 106, 297, 426, 16], [731, 62, 331, 499, 0]];
      const cards = await Promise.all(art.images.map(async (url, i) => {
        const [x, y, w, h, rotate] = spots[i];
        return picture(await crop(await load(url), w - 14, h - 14), x, y, w, h, { border: 7, r: 9, rotate, shadow: true });
      }));
      return dots(ink) + disc(theme === "red" ? "#111115" : undefined) + cards.join("");
    }
    case "cast": {
      const tiles = await Promise.all(art.images.map(async (url, i) => picture(
        await crop(await load(url), 235, 239, { y: 0.25 }),
        641 + (i % 2) * 254, 60 + Math.floor(i / 2) * 258, 247, 251, { border: 6, color: "#101014" },
      )));
      return dots(ink) + disc() + `<g transform="rotate(5 898 315)">${tiles.join("")}</g>`;
    }
    case "open": {
      const pages = await Promise.all(art.images.map(async (url, i) => {
        const x = 616 + 289 * i;
        const [cx, cy] = [x + 145.5, 312];
        const src = await crop(await load(url), 247, 317, { y: 0.3, gray: true });
        return `<g transform="translate(${cx} ${cy}) skewY(${i ? -6 : 6}) translate(${-cx} ${-cy})">
          <rect x="${x}" y="131" width="291" height="388" fill="#000"/><rect x="${x}" y="126" width="291" height="388" fill="#ddd"/>
          <rect x="${x}" y="118" width="291" height="388" fill="#fff"/>
          ${picture(src, x + 17, 136, 255, 325, { border: 4, color: "#000" })}
          <rect x="${x}" y="118" width="291" height="388" fill="url(#fold${i})"/></g>`;
      }));
      return dots(ink) + disc(theme === "red" ? "#111115" : undefined)
        + `<g transform="translate(906 323) rotate(-7) scale(.91) translate(-906 -323)" filter="url(#shadow)">${pages.join("")}</g>`;
    }
  }
}

/** The picture side of a card, without its text. */
export async function drawArt(art: Art, theme: "black" | "white" | "red"): Promise<Buffer> {
  const background = { black: "#0c0c10", white: "#f7f4ee", red: "#d81e2b" }[theme];
  const ink = { black: "#faf8f3", white: "#101013", red: "#ffffff" }[theme];
  const shade = (offset: number, opacity: number) => `<stop offset="${offset}" stop-color="#09090d" stop-opacity="${opacity}"/>`;
  const fold = (i: number) => `<linearGradient id="fold${i}" x1="${i ? 0 : 1}" x2="${i ? 1 : 0}"><stop stop-opacity=".33"/><stop offset=".18" stop-opacity="0"/></linearGradient>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="20" stdDeviation="26" flood-color="#000" flood-opacity=".5"/></filter>
    <pattern id="dots" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="1.7" fill="${ink}"/></pattern>
    <radialGradient id="fade" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(948 334) scale(440 460)"><stop stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <mask id="dotfade" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="url(#fade)"/></mask>
    <linearGradient id="side">${shade(0, 1)}${shade(0.22, 0.96)}${shade(0.4, 0.86)}${shade(0.78, 0)}</linearGradient>
    <linearGradient id="floor" x1="0" y1="1" x2="0" y2="0">${shade(0, 0.53)}${shade(0.6, 0)}</linearGradient>
    ${fold(0)}${fold(1)}</defs>
    <rect width="${W}" height="${H}" fill="${background}"/>${await draw(art, ink, theme)}</svg>`;
  return sharp(Buffer.from(svg), { unlimited: true }).png().toBuffer();
}
