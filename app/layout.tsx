import type { Metadata, Viewport } from "next";
import { ServiceWorkerRegistration } from "@/components/ServiceWorkerRegistration";
import "./globals.css";

export const metadata: Metadata = {
  title: "BebeStat",
  description: "두 부모가 함께 쓰는 신생아 건강 기록 앱",
  applicationName: "BebeStat",
  icons: {
    icon: [{ url: "/bebestat-icon-32.png", sizes: "32x32", type: "image/png" }],
    apple: [{ url: "/bebestat-apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "BebeStat",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fff9ef" },
    { media: "(prefers-color-scheme: dark)", color: "#171a18" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}<ServiceWorkerRegistration /></body>
    </html>
  );
}
