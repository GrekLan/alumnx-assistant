import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Alumnx AI Labs Assistant",
  description: "Ask about Alumnx AI Labs programs, or upload a resume to find matching jobs.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0b5c4d", interactiveWidget: "resizes-content" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
