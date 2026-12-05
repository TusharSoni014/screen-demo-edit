import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "clauditor studio",
  description: "Review and run screen demo edits made with clauditor",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
