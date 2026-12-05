import type { Metadata, Viewport } from "next";
import { Archivo, Fredoka } from "next/font/google";
import "./globals.css";
import { ServiceWorkerRegister } from "@/components/push-setup";
import { Providers } from "@/components/providers";

const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-archivo",
  display: "swap",
});
const fredoka = Fredoka({ subsets: ["latin"], variable: "--font-fredoka", display: "swap" });

export const metadata: Metadata = {
  title: "Hermes",
  description: "Les missions de ton asso, suivies jusqu'au bout.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Hermes", statusBarStyle: "black-translucent" },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#14213d",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${archivo.variable} ${fredoka.variable}`}>
      <body className="font-sans text-[15px]">
        <ServiceWorkerRegister />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
