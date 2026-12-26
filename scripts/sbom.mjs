#!/usr/bin/env node
/**
 * CycloneDX 1.5 SBOM for AgentGit, from package.json + installed versions.
 *
 *   node scripts/sbom.mjs [out.json]
 *
 * Every runtime and development dependency becomes a library component with
 * a pkg:npm purl. The file is deterministic apart from the timestamp and
 * serial number, so two runs on the same tree differ only in those fields.
 */
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));

function installedVersion(name, fallback) {
  try {
    return JSON.parse(readFileSync(path.join(root, "node_modules", name, "package.json"), "utf8")).version;
  } catch {
    return String(fallback).replace(/^[\^~]/, "");
  }
}

const components = [];
const seen = new Set();
for (const [name, range] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
  if (seen.has(name)) continue;
  seen.add(name);
  const version = installedVersion(name, range);
  const purl = `pkg:npm/${name.replace("@", "%40").replace("/", "%2F")}@${version}`;
  components.push({
    type: "library",
    "bom-ref": purl,
    name,
    version,
    purl,
    scope: pkg.dependencies?.[name] ? "required" : "optional",
  });
}
components.sort((a, b) => a.name.localeCompare(b.name));

const sbom = {
  bomFormat: "CycloneDX",
  specVersion: "1.5",
  serialNumber: `urn:uuid:${randomUUID()}`,
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    tools: [{ vendor: "AgentGit", name: "sbom.mjs", version: pkg.version }],
    component: {
      type: "application",
      "bom-ref": `pkg:npm/agentgit@${pkg.version}`,
      name: "agentgit",
      version: pkg.version,
      purl: `pkg:npm/agentgit@${pkg.version}`,
    },
  },
  components,
};

const json = JSON.stringify(sbom, null, 2);
if (process.argv[2]) writeFileSync(process.argv[2], json);
else console.log(json);
console.error(`sbom: ${components.length} components, digest ${createHash("sha256").update(json).digest("hex").slice(0, 16)}`);
