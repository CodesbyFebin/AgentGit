"use client";

/**
 * Sentient template components — the signature interactions ported from the
 * reference UI/UX template, retuned to the AgenticGit industrial palette.
 *
 *  - useScramble : the glitch-in text effect (loader + hero title)
 *  - Loader      : the once-per-visit boot screen (scramble code + eye)
 *  - BracketLink : the [+] reveal link
 *  - Eyebrow     : the uppercase tracked label
 */

import { useEffect, useState } from "react";

const GLITCH_CHARS = "!<>-_\\/[]{}—=+*^?#_";

export function useScramble(text: string, active: boolean) {
  const [out, setOut] = useState(text);
  useEffect(() => {
    if (!active) {
      // reset to plain text when scrambling stops — synchronous reset is intended
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOut(text);
      return;
    }
    let i = 0;
    const id = window.setInterval(() => {
      i += 1;
      if (i > text.length + 4) {
        setOut(text);
        window.clearInterval(id);
        return;
      }
      setOut(
        text
          .split("")
          .map((c, idx) =>
            idx < i - 3 || c === " " ? c : GLITCH_CHARS[Math.floor(Math.random() * GLITCH_CHARS.length)]
          )
          .join("")
      );
    }, 28);
    return () => window.clearInterval(id);
  }, [text, active]);
  return out;
}

/** The boot loader — runs once per browser session (gated by sessionStorage).
 * Hydration-safe: renders null on the server and during the first client paint,
 * then flips on in an effect so server/client markup match. */
export function Loader() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (sessionStorage.getItem("sf_loaded")) return;
    // legitimate once-per-session boot — flip on after mount
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVisible(true);
    const t = window.setTimeout(() => {
      setVisible(false);
      try {
        sessionStorage.setItem("sf_loaded", "1");
      } catch {
        /* ignore */
      }
    }, 1900);
    return () => window.clearTimeout(t);
  }, []);

  const l1 = useScramble("def proof(task, agent, model):", visible);
  const l2 = useScramble('  return commit(task) if verify(gates) else None', visible);
  const l3 = useScramble('# → receipt · hash-chained · Merkle-anchored', visible);

  if (!visible) return null;
  return (
    <div className="fixed inset-0 z-[3000] overflow-y-auto bg-[#0A0A0A] text-[#FAFAFA]">
      <div className="flex min-h-full items-center justify-center p-6">
        <div className="w-full max-w-5xl">
          <div className="mb-10 flex items-center justify-between">
            <span className="sf-eyebrow text-[#FFE600]">AgenticGit · boot</span>
            <span className="sf-mono text-[1.3rem] text-[#A3A3A3]">verifying substrate…</span>
          </div>
          <div className="grid items-center gap-10 md:grid-cols-[1.1fr_.9fr]">
            <div className="sf-code text-[1.5rem] text-[#FAFAFA]">
              <span className="text-[#FFE600]">{l1}</span>
              <span className="tab1 text-[#A3A3A3]">{l2}</span>
              <span className="tab2 text-[#A3A3A3]">{l3}</span>
              <span className="tab1 mt-4 text-[#A3A3A3]">chain = Chain(); chain.push(receipt)</span>
              <span className="tab1 text-[#A3A3A3]">return chain.root()  # ~5µs verify</span>
            </div>
            <div className="flex flex-col items-center gap-4">
              <div className="sf-loader-eye">
                <div className="sf-loader-eye-inner">◉</div>
              </div>
              <p className="max-w-[28rem] text-center text-[1.4rem] text-[#A3A3A3] [overflow-wrap:anywhere]">
                task = commit = proof · systems that prove what happened
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The [+] reveal bracket link. */
export function BracketLink({
  children,
  href = "#",
  onDark = true,
}: {
  children: React.ReactNode;
  href?: string;
  onDark?: boolean;
}) {
  return (
    <a
      href={href}
      className={`sf-link-bracket sf-mono ${onDark ? "text-[#FAFAFA]" : "text-[#0A0A0A]"}`}
    >
      <span>{children}</span>
      <span className="sf-bracket-wrap text-[#FFE600]">
        <span>[</span>
        <span>+</span>
        <span>]</span>
      </span>
    </a>
  );
}

/** The uppercase tracked eyebrow label. */
export function Eyebrow({ children, color = "#FFE600" }: { children: React.ReactNode; color?: string }) {
  return <div className="sf-eyebrow" style={{ color }}>{children}</div>;
}

/**
 * Nav theme switcher — the template's signature IntersectionObserver that
 * watches every `[data-nav-color]` section and returns the active theme
 * ("light" | "dark" | "blue") so the nav bar can retune its blur per section.
 */
export function useNavTheme(): "light" | "dark" | "blue" {
  const [theme, setTheme] = useState<"light" | "dark" | "blue">("dark");
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sections = Array.from(
      document.querySelectorAll<HTMLElement>("[data-nav-color]")
    );
    if (sections.length === 0) return;
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            const t = e.target.getAttribute("data-nav-color");
            setTheme((t as "light" | "dark" | "blue") || "dark");
          }
        });
      },
      { threshold: 0.35 }
    );
    sections.forEach((s) => obs.observe(s));
    return () => obs.disconnect();
  }, []);
  return theme;
}
