import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Playfair_Display } from "next/font/google";
import "./globals.css";
import { AppStateProvider } from "@/lib/state/app-state";
import { ToastProvider } from "@/components/ui";

// Fonts are downloaded at build time and self-hosted: no runtime call to Google.
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const playfair = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
  weight: ["600", "700"],
});
const jetbrains = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  weight: ["400", "700"],
});

export const metadata: Metadata = {
  title: { default: "BK's Perfect Fit Collections", template: "%s · BK's Perfect Fit" },
  description: "Inventory and point of sale — demo with sample data, running in your browser.",
};

export const viewport: Viewport = { themeColor: "#000000" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en-LR"
      className={`${inter.variable} ${playfair.variable} ${jetbrains.variable} antialiased`}
    >
      <body className="min-h-dvh">
        <AppStateProvider>
          <ToastProvider>{children}</ToastProvider>
        </AppStateProvider>
      </body>
    </html>
  );
}
