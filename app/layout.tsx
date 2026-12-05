import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { ServiceWorkerRegistration } from "@/components/ServiceWorkerRegistration";
import "./globals.css";

export const metadata: Metadata = {
  title: "HARUWA — 하루와",
  description: "두 부모가 함께 쓰는 신생아 건강 기록 앱",
  applicationName: "HARUWA",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon-v1.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "HARUWA",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#181a1e" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>
        {children}
        <ServiceWorkerRegistration />
        {/* Let React hydrate the original viewport before changing its content. */}
        <Script id="installed-app-viewport" strategy="afterInteractive">{`
          if (navigator.standalone === true || window.matchMedia("(display-mode: standalone) and (pointer: coarse)").matches) {
            const viewport = document.querySelector('meta[name="viewport"]');
            if (viewport) viewport.content += ", minimum-scale=1, maximum-scale=1, user-scalable=no";
          }
        `}</Script>
      </body>
    </html>
  );
}
