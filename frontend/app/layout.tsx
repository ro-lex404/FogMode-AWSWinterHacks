import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Fog Mode — Winter Train Connection Risk Monitor",
  description:
    "Event-driven two-leg winter train connection monitor with staleness penalties, hysteresis alerts, and actionable fallback routing.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
