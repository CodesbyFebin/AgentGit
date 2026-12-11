import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { AuthForm } from "@/components/forge/forms";

export const dynamic = "force-dynamic";

export default async function SignupPage() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0A0A0A] px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center bg-[#FFE600] font-mono text-base font-black text-[#0A0A0A]">
            ag
          </span>
          <div className="leading-tight">
            <div className="sf-mono text-sm font-bold text-[#FAFAFA]">AgenticGit</div>
            <div className="sf-mono text-[9px] uppercase tracking-[0.22em] text-[#FFE600]">live forge</div>
          </div>
        </div>
        <h1 className="sf-mono text-lg font-black tracking-tight text-[#FAFAFA]">create account</h1>
        <p className="sf-mono mt-1 mb-6 text-[10px] uppercase tracking-[0.18em] text-[#6B6B6B]">
          first account becomes the forge owner
        </p>
        <AuthForm mode="signup" />
        <p className="sf-mono mt-6 text-center text-[10px] uppercase tracking-[0.18em] text-[#6B6B6B]">
          already have one?{" "}
          <Link href="/login" className="text-[#FFE600] hover:underline">
            sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
