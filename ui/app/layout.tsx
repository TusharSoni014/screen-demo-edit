import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "sde studio",
  description: "Review and run screen demo edits made with sde",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
