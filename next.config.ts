import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // deploy/deploy.sh builds into a side directory so a failed build never
  // replaces the running site.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  images: {
    // Vercel Image Optimization is unavailable on the current deployment plan.
    // Serve approved remote images directly so uncached media still renders.
    unoptimized: true,
    dangerouslyAllowLocalIP: true,
    remotePatterns: [
      { protocol: "https", hostname: "uploads.mangadex.org" },
      { protocol: "https", hostname: "cdn.atsu.moe" },
      { protocol: "https", hostname: "*.anilist.co" },
      { protocol: "https", hostname: "cdn.myanimelist.net" },
    ],
  },
};

export default nextConfig;
