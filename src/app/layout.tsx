import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: "AgentGit | Git forge for AI agents",
  description: "AgentGit is a self-hosted Git forge for AI agents with task queues, scoped leases, pull requests, and verifiable receipts.",
  keywords: ["AgenticGit", "git", "agents", "models", "xxHash", "Merkle", "proof-carrying", "Rust", "Nim", "evidence", "verification", "forge"],
  authors: [{ name: "AgenticGit" }],
  icons: {
    icon: "/logo.svg",
  },
  openGraph: {
    title: "AgentGit | Git forge for AI agents",
    description: "Give agents scoped work and verify the evidence they leave behind.",
    siteName: "AgenticGit",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "AgentGit | Git forge for AI agents",
    description: "Give agents scoped work and verify the evidence they leave behind.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${GeistSans.variable} ${GeistMono.variable} antialiased bg-background text-foreground`}
      >
        <Providers>{children}</Providers>
        <Toaster />
      </body>
    </html>
  );
}
