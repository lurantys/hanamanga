import Image from "next/image";
import { HERO_FALLBACK_GRADIENT } from "@/lib/ui";

type HeroArtworkProps = {
  bannerSrc: string | null;
  coverSrc: string | null;
};

/**
 * Hero background. Banners are usually ~4.75:1, far wider than any hero box,
 * so instead of cropping to cover it, the dimmed artwork keeps its own shape,
 * drifts sideways to reveal its full width, and fades into a blurred mirror of
 * itself below. See `.hero-artwork` in globals.css. Both layers use one URL,
 * so the browser downloads the file once.
 */
export function HeroArtwork({ bannerSrc, coverSrc }: HeroArtworkProps) {
  if (bannerSrc) {
    return (
      <div aria-hidden className="hero-artwork">
        <div className="hero-artwork-track">
          <Image
            src={bannerSrc}
            alt=""
            priority
            width={1900}
            height={400}
            sizes="100vw"
            referrerPolicy="no-referrer"
            className="hero-artwork-sharp"
          />
          <Image
            src={bannerSrc}
            alt=""
            width={1900}
            height={400}
            sizes="100vw"
            referrerPolicy="no-referrer"
            className="hero-artwork-mirror"
          />
        </div>
        <div className="absolute inset-0 z-[2] bg-zinc-950/40" />
      </div>
    );
  }
  if (coverSrc) {
    return (
      <>
        <Image
          src={coverSrc}
          alt=""
          priority
          fill
          sizes="100vw"
          referrerPolicy="no-referrer"
          className="scale-125 object-cover object-top blur-2xl"
        />
        <div aria-hidden className="absolute inset-0 bg-zinc-950/40" />
      </>
    );
  }
  return <div aria-hidden className="absolute inset-0" style={{ background: HERO_FALLBACK_GRADIENT }} />;
}
