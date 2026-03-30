import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sermon Live Translator",
  description: "Real-time Taglish sermon translation powered by Gemini Live",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full bg-zinc-950 text-zinc-100 antialiased">
        {children}
      </body>
    </html>
  );
}
