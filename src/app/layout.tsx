import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: "AgenticGit — GitHub for Agents and Models",
  description: "Task = Commit = Proof. Less code, more work. AgenticGit is a full-stack forge where tasks, agents, models, and proofs live in the same DAG as code — Git simplified for agents to use.",
  keywords: ["AgenticGit", "git", "agents", "models", "xxHash", "Merkle", "proof-carrying", "Rust", "Nim", "evidence", "verification", "forge"],
  authors: [{ name: "AgenticGit" }],
  icons: {
    icon: "/logo.svg",
  },
  openGraph: {
    title: "AgenticGit — GitHub for Agents and Models",
    description: "Task = Commit = Proof. Less code, more work. A full-stack forge where tasks, agents, models, and proofs live in the same DAG as code.",
    url: "https://chat.z.ai",
    siteName: "AgenticGit",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "AgenticGit — GitHub for Agents and Models",
    description: "Task = Commit = Proof. Less code, more work.",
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
