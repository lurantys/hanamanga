import MangaImage from "@/components/MangaImage";
import { HERO_FALLBACK_GRADIENT } from "@/lib/ui";

type HeroArtworkProps = {
  bannerSrc: string | null;
  coverSrc: string | null;
  dim?: boolean;
};

const TMDB = "https://image.tmdb.org/t/p/";
export const isBackdrop = (src: string) => src.startsWith(TMDB);

/** 16:9 TMDB artwork. Computers get the full-size file. */
export function Backdrop({ src, className = "" }: { src: string; className?: string }) {
  const file = src.slice(src.lastIndexOf("/"));
  return (
    // eslint-disable-next-line @next/next/no-img-element -- the image optimizer is off, and TMDB has its own sizes
    <img
      src={src}
      srcSet={`${TMDB}w780${file} 780w, ${TMDB}w1280${file} 1280w, ${TMDB}original${file} 1920w`}
      sizes="(max-aspect-ratio: 1/1) 60vh, 100vw"
      alt=""
      fetchPriority="high"
      referrerPolicy="no-referrer"
      className={`absolute inset-0 h-full w-full object-cover object-[center_20%] ${className}`}
    />
  );
}

/**
 * Hero background. Banners are usually ~4.75:1, far wider than any hero box,
 * so instead of cropping to cover it, the dimmed artwork keeps its own shape,
 * drifts sideways to reveal its full width, and fades into a blurred mirror of
 * itself below. See `.hero-artwork` in globals.css. Both layers use one URL,
 * so the browser downloads the file once.
 */
export function HeroArtwork({ bannerSrc, coverSrc, dim = true }: HeroArtworkProps) {
  if (bannerSrc && isBackdrop(bannerSrc)) {
    return (
      <div aria-hidden className="absolute inset-0">
        <Backdrop src={bannerSrc} />
        {dim && <div className="absolute inset-0 bg-zinc-950/40" />}
      </div>
    );
  }
  if (bannerSrc) {
    return (
      <div aria-hidden className="hero-artwork">
        <div className="hero-artwork-track">
          <MangaImage
            src={bannerSrc}
            fallback={coverSrc}
            alt=""
            priority
            width={1900}
            height={400}
            sizes="100vw"
            referrerPolicy="no-referrer"
            className="hero-artwork-sharp"
          />
          <MangaImage
            src={bannerSrc}
            fallback={coverSrc}
            alt=""
            width={1900}
            height={400}
            sizes="100vw"
            referrerPolicy="no-referrer"
            className="hero-artwork-mirror"
          />
        </div>
        {dim && <div className="absolute inset-0 z-[2] bg-zinc-950/40" />}
      </div>
    );
  }
  if (coverSrc) {
    return (
      <>
        <MangaImage
          src={coverSrc}
          alt=""
          priority
          fill
          sizes="100vw"
          referrerPolicy="no-referrer"
          className="scale-125 object-cover object-top blur-2xl"
        />
        {dim && <div aria-hidden className="absolute inset-0 bg-zinc-950/40" />}
      </>
    );
  }
  return <div aria-hidden className="absolute inset-0" style={{ background: HERO_FALLBACK_GRADIENT }} />;
}
