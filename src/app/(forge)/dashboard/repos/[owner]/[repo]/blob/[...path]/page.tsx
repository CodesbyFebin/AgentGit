import { requireDashboardUser } from "@/lib/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getMemberRepo } from "@/lib/git/repos";
import { readBlob } from "@/lib/git/store";
import { Panel } from "@/components/forge/ui";

export const dynamic = "force-dynamic";

export default async function BlobPage({
  params,
  searchParams,
}: {
  params: Promise<{ owner: string; repo: string; path: string[] }>;
  searchParams: Promise<{ ref?: string }>;
}) {
  const { owner, repo, path } = await params;
  const { ref } = await searchParams;
  const { id: userId } = await requireDashboardUser();
  const membership = await getMemberRepo(owner, repo, userId);
  if (!membership) notFound();
  const row = membership.repo;

  const filePath = path.join("/");
  const branch = ref || row.defaultBranch;
  let raw: Buffer;
  try {
    raw = await readBlob(owner, repo, branch, filePath);
  } catch {
    notFound();
  }
  const binary = raw.includes(0);
  const text = binary ? "" : raw.toString("utf8");

  return (
    <div className="space-y-4">
      <header className="space-y-2">
        <Link href={`/dashboard/repos/${owner}/${repo}`} className="sf-mono text-[10px] uppercase tracking-[0.2em] text-[#A3A3A3] hover:text-[#FFE600]">
          ← {owner}/{repo}
        </Link>
        <h1 className="sf-mono text-sm font-bold text-[#FAFAFA]">
          {filePath} <span className="text-[#6B6B6B]">@ {branch}</span>
        </h1>
      </header>
      <Panel title={`${raw.length} bytes · ${binary ? "binary" : "text"}`}>
        {binary ? (
          <p className="sf-mono py-6 text-center text-xs text-[#6B6B6B]">binary file — not rendered</p>
        ) : (
          <pre className="sf-mono max-h-[70vh] overflow-auto whitespace-pre text-[11px] leading-relaxed text-[#D4D4D4]">{text}</pre>
        )}
      </Panel>
    </div>
  );
}
