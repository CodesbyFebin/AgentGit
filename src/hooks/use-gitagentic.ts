"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { EvidenceSource, ProofJSON } from "@/lib/proof";

/** Types mirroring the server DTOs (no bigints — JSON-safe). */
export interface ReceiptDTO {
  id: number;
  source: EvidenceSource;
  taskSpec: string;
  code: string;
  output: string;
  model: string;
  timestamp: string;
  gateBitmask: number;
  commit: string;
  taskSpecHash: string;
  codeHash: string;
  outputHash: string;
  prevLeafHex: string;
  leafHex: string;
  recomputedLeafHex: string;
  leafMatches: boolean;
}

export interface ChainDTO {
  ok: boolean;
  receipts: ReceiptDTO[];
  rootHex: string;
  consistent: boolean;
  count: number;
}

export interface VerifyResult {
  ok: boolean;
  found: boolean;
  index?: number;
  verifies?: boolean;
  proofHex?: string[];
  rootHex?: string;
}

const BASE = "/api/gitagentic";

/** GET /chain — the full hash-chained receipt set + Merkle root. */
export function useChain() {
  return useQuery<ChainDTO>({
    queryKey: ["chain"],
    queryFn: async () => {
      const r = await fetch(`${BASE}/chain`, { cache: "no-store" });
      if (!r.ok) throw new Error(`chain fetch failed: ${r.status}`);
      return r.json();
    },
  });
}

/** POST /submit — append a receipt. */
export function useSubmit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (opts: {
      taskSpec: string;
      code: string;
      output: string;
      model?: string;
      source?: EvidenceSource;
    }) => {
      const r = await fetch(`${BASE}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(opts),
      });
      if (!r.ok) throw new Error(`submit failed: ${r.status}`);
      return r.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["chain"] }),
  });
}

/** POST /proof — build the canonical proof.json for a receipt. */
export function useProof() {
  return useMutation({
    mutationFn: async (leafHex: string) => {
      const r = await fetch(`${BASE}/proof`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ leafHex }),
      });
      if (!r.ok) throw new Error(`proof failed: ${r.status}`);
      return (await r.json()) as { ok: boolean; proof?: ProofJSON; verified?: boolean };
    },
  });
}

/** POST /verify — verify a leaf against the root. */
export function useVerify() {
  return useMutation({
    mutationFn: async (leafHex: string) => {
      const r = await fetch(`${BASE}/verify`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ leafHex }),
      });
      if (!r.ok) throw new Error(`verify failed: ${r.status}`);
      return (await r.json()) as VerifyResult;
    },
  });
}

/** POST /reset — wipe the chain. */
export function useReset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const r = await fetch(`${BASE}/reset`, { method: "POST" });
      if (!r.ok) throw new Error(`reset failed: ${r.status}`);
      return r.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["chain"] }),
  });
}

/** POST /seed — seed the 4-receipt demo chain. */
export function useSeed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const r = await fetch(`${BASE}/seed`, { method: "POST" });
      if (!r.ok) throw new Error(`seed failed: ${r.status}`);
      return r.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["chain"] }),
  });
}

/** GET /probes — server-computed parity probes. */
export function useProbes() {
  return useQuery<{ ok: boolean; probes: { input: string; hex: string }[] }>({
    queryKey: ["probes"],
    queryFn: async () => {
      const r = await fetch(`${BASE}/probes`, { cache: "no-store" });
      if (!r.ok) throw new Error(`probes fetch failed: ${r.status}`);
      return r.json();
    },
  });
}

/**
 * POST /hash — server-computed XXH64, debounced. Returns null while pending.
 * Used to prove the browser and server agree on the hash of the same input.
 */
export function useServerHash(input: string, debounceMs = 250) {
  const [debounced, setDebounced] = useState(input);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(input), debounceMs);
    return () => clearTimeout(t);
  }, [input, debounceMs]);

  return useQuery<{ hex: string; bytes: number }>({
    queryKey: ["hash", debounced],
    queryFn: async () => {
      const r = await fetch(`${BASE}/hash`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ input: debounced }),
      });
      if (!r.ok) throw new Error(`hash fetch failed: ${r.status}`);
      return r.json();
    },
    enabled: debounced.length > 0 || true,
  });
}
