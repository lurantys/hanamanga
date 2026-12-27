import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { Geist, Zen_Kaku_Gothic_New } from "next/font/google";
import { WipProvider } from "@/components/WipProvider";
import { NavigationLoader } from "@/components/NavigationLoader";
import { AuthProvider } from "@/lib/auth";
import { fixedCardUrl } from "@/lib/share/metadata";
import { SITE_URL } from "@/lib/site";
import "./globals.css";

const siteUrl = SITE_URL;
const shareImage = { url: fixedCardUrl("home"), width: 1200, height: 630, type: "image/jpeg", alt: "Hana" };

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const zenKaku = Zen_Kaku_Gothic_New({
  variable: "--font-zen-kaku",
  subsets: ["latin"],
  weight: ["500", "700", "900"],
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "Hana | Manga & Webtoon Reader",
  description:
    "Read manga, manhwa, manhua, and webtoons online with Hana. Discover new series and keep your reading in one place.",
  applicationName: "Hana",
  appleWebApp: {
    capable: true,
    title: "Hana",
    statusBarStyle: "black",
  },
  icons: {
    icon: [
      { url: "/lightmodeicon.png", media: "(prefers-color-scheme: light)" },
      { url: "/icon.png", media: "(prefers-color-scheme: dark)" },
    ],
    apple: "/apple-touch-icon.png",
  },
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
  openGraph: {
    type: "website",
    url: siteUrl,
    siteName: "Hana",
    title: "Hana | Manga & Webtoon Reader",
    description:
      "Read manga, manhwa, manhua, and webtoons online with Hana. Discover new series and keep your reading in one place.",
    images: [shareImage],
  },
  twitter: {
    card: "summary_large_image",
    title: "Hana | Manga & Webtoon Reader",
    description:
      "Read manga, manhwa, manhua, and webtoons online with Hana. Discover new series and keep your reading in one place.",
    images: [shareImage],
  },
  alternates: {
    canonical: siteUrl,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#09090b",
};

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${siteUrl}/#website`,
      url: siteUrl,
      name: "Hana",
      alternateName: "Hanamanga",
      description:
        "Read manga, manhwa, manhua, and webtoons online with Hana.",
      publisher: { "@id": `${siteUrl}/#organization` },
      potentialAction: {
        "@type": "SearchAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: `${siteUrl}/search?q={search_term_string}`,
        },
        "query-input": "required name=search_term_string",
      },
    },
    {
      "@type": "Organization",
      "@id": `${siteUrl}/#organization`,
      name: "Hana",
      alternateName: "Hanamanga",
      url: siteUrl,
      logo: `${siteUrl}/logo-v2.png`,
      sameAs: [
        "https://github.com/lurantys/hanamanga",
      ],
    },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${zenKaku.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-zinc-950 text-zinc-50">
        <AuthProvider>
          <WipProvider>
            {children}
            <NavigationLoader />
          </WipProvider>
        </AuthProvider>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(structuredData),
          }}
        />
        {process.env.VERCEL ? <Analytics /> : null}
      </body>
    </html>
  );
}
