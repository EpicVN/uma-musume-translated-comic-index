import type { Metadata, Viewport } from "next";
import "./globals.css";
import NextTopLoader from "nextjs-toploader";
import PageLoadingOverlay from "@/components/PageLoadingOverlay";
import GlobalToast from "@/components/GlobalToast";
import BackToTopButton from "@/components/BackToTopButton";
import Footer from "@/components/Footer";
import SiteThemeProvider from "@/components/SiteThemeProvider";
// import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import MaintenanceBanner from "../components/MaintenanceBanner";
import { getSiteSettings } from "@/lib/site-settings";

export const viewport: Viewport = {
  themeColor: "#0b1622",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL("https://uma-index.top"),
  applicationName: "A Certain Umazing Index",
  appleWebApp: {
    capable: true,
    title: "Umazing Index",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/icon-192.png",
    apple: "/icon-192.png",
  },

  title: {
    default: "A Certain Umazing Index | Uma Musume Comic Archive",
    template: "%s | A Certain Umazing Index",
  },
  description:
    "An archive for translated Uma Musume comics on X (Twitter) & Cubari.",
  keywords: [
    "Uma Musume",
    "Umamusume",
    "manga",
    "comics",
    "translation",
    "archive",
    "Cubari",
  ],
  authors: [{ name: "Umazing Index" }],
  creator: "Umazing Index",
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://uma-index.top",
    title: "A Certain Umazing Index | Uma Musume Comic Archive",
    description:
      "An archive for translated Uma Musume comics on X (Twitter) & Cubari.",
    siteName: "A Certain Umazing Index",
    images: [
      {
        url: "/opengraph-image.png",
        width: 1200,
        height: 630,
        alt: "A Certain Umazing Index Preview",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "A Certain Umazing Index | Uma Musume Comic Archive",
    description:
      "An archive for translated Uma Musume comics on X (Twitter) & Cubari.",
    images: ["/opengraph-image.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
};

export default async function RootLayout({
  children,
  modal,
}: {
  children: React.ReactNode;
  modal: React.ReactNode;
}) {
  const siteSettings = await getSiteSettings();

  return (
    <html lang="en">
      <head>
        <link
          rel="preconnect"
          href="https://pbs.twimg.com"
          crossOrigin="anonymous"
        />
        <link rel="dns-prefetch" href="https://pbs.twimg.com" />
        <link
          rel="preconnect"
          href="https://images.microcms-assets.io"
          crossOrigin="anonymous"
        />
      </head>
      <body className="bg-[#0b1622] text-[#bcbec0] min-h-screen flex flex-col antialiased selection:bg-[#3db4f2]/30 selection:text-white">
        <NextTopLoader
          color="#3db4f2"
          initialPosition={0.08}
          crawlSpeed={200}
          height={3}
          crawl={true}
          showSpinner={false}
          shadow="0 0 10px #3db4f2, 0 0 5px #3db4f2"
        />

        <SiteThemeProvider
          theme={siteSettings.theme}
          snowIntensity={siteSettings.snowIntensity}
        >
          <PageLoadingOverlay>
            {siteSettings.maintenanceEnabled && (
              <MaintenanceBanner
                title={siteSettings.maintenanceTitle}
                message={siteSettings.maintenanceMessage}
              />
            )}
            {children}
            {modal}
            {/* <Analytics /> */}
            <GlobalToast />
            <BackToTopButton />
            <SpeedInsights />
          </PageLoadingOverlay>
        </SiteThemeProvider>

        <Footer siteTheme={siteSettings.theme} />
      </body>
    </html>
  );
}
