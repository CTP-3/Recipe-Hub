// Root layout wrapped around every page: fonts, theme, PWA metadata, and the
// app shell with the fixed bottom navigation, over the plain cream background
// (.decor-bg in globals.css). The shell is fluid: full width
// on phones, capped at 45rem (720px) and centered on tablets and desktops so
// rows never stretch across a wide screen. Content starts 56px from
// the top and leaves room at the bottom for the nav (or the recipe save bar).
import type { Metadata, Viewport } from "next";
import { Fraunces, Nunito } from "next/font/google";
import BottomNav from "../components/BottomNav";
import "./globals.css";

// Serif display face for headings and a rounded sans for body text. next/font
// self-hosts both at build time, so no request goes to Google at runtime.
// Both are variable fonts, so every weight the design uses (Fraunces 600/700,
// Nunito 400/600/700) is included; listing weights explicitly breaks
// Turbopack's font loader for Fraunces.
const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap",
});
const nunito = Nunito({
  subsets: ["latin"],
  variable: "--font-nunito",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Recipe Hub",
  description: "Turn cooking videos into recipes and keep the ones you love.",
  applicationName: "Recipe Hub",
  appleWebApp: { capable: true, title: "Recipe Hub", statusBarStyle: "default" },
  icons: {
    icon: [{ url: "/icons/192", type: "image/png", sizes: "192x192" }],
    apple: [{ url: "/icons/180", sizes: "180x180" }],
  },
};

// viewport-fit=cover lets the bottom nav use env(safe-area-inset-bottom).
export const viewport: Viewport = {
  themeColor: "#0B6B3A",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// Renders the current page inside the app column, above the bottom nav.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${fraunces.variable} ${nunito.variable}`}>
      <body className="decor-bg min-h-dvh font-sans text-ink antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-full focus:bg-brand focus:px-4 focus:py-2 focus:text-white"
        >
          Skip to content
        </a>
        <div className="relative mx-auto min-h-dvh max-w-[45rem]">
          <main
            id="main"
            className="pb-[calc(7.5rem+env(safe-area-inset-bottom))] pt-[calc(56px+env(safe-area-inset-top))]"
          >
            {children}
          </main>
          <BottomNav />
        </div>
      </body>
    </html>
  );
}
