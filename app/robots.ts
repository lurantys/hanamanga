import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/library", "/search", "/read/", "/anime", "/watch/", "/share", "/og/"],
      },
      // These fetch a link to show its preview when someone shares it.
      {
        userAgent: ["Twitterbot", "facebookexternalhit", "LinkedInBot", "Discordbot", "Slackbot", "TelegramBot", "WhatsApp", "Pinterestbot", "redditbot"],
        allow: "/",
        disallow: ["/api/"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
