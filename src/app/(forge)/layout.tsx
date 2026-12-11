import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { NavLinks, LogoutButton } from "@/components/forge/actions";
import { APP_VERSION, BUILD_STAMP } from "@/lib/version";

export default async function ForgeLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#FAFAFA]">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0A0A0A]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
          <Link href="/dashboard" className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center bg-[#FFE600] font-mono text-sm font-black text-[#0A0A0A]">
              ag
            </span>
            <span className="leading-tight">
              <span className="sf-mono block text-xs font-bold tracking-wide">AgenticGit</span>
              <span className="sf-mono block text-[9px] uppercase tracking-[0.22em] text-[#FFE600]">live forge</span>
            </span>
          </Link>
          <div className="flex items-center gap-4">
            <Link href="/" className="sf-mono hidden text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3] hover:text-[#FAFAFA] sm:block">
              protocol site
            </Link>
            <span className="sf-mono hidden text-[10px] uppercase tracking-[0.18em] text-[#6B6B6B] md:block">
              {user.email}
            </span>
            <LogoutButton />
          </div>
        </div>
      </header>
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 md:flex-row">
        <aside className="md:w-52 md:shrink-0">
          <NavLinks />
          <div className="mt-6 border border-white/10 bg-[#0E0E0C] p-3">
            <p className="sf-mono text-[9px] uppercase tracking-[0.2em] text-[#6B6B6B]">intent → proof</p>
            <p className="sf-mono mt-2 text-[10px] leading-relaxed text-[#A3A3A3]">
              intent → lease → action → gate → commit → proof
            </p>
          </div>
        </aside>
        <main className="min-w-0 flex-1 pb-16">
          {children}
          <footer className="mt-10 border-t border-white/10 pt-3">
            <p className="sf-mono text-[9px] uppercase tracking-[0.18em] text-[#4A4A4A]">
              agentgit v{APP_VERSION} · build {BUILD_STAMP}
            </p>
          </footer>
        </main>
      </div>
    </div>
  );
}
