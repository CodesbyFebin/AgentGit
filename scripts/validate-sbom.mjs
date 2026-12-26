#!/usr/bin/env node
/**
 * Validate a CycloneDX SBOM against the pinned official schema.
 *
 *   node scripts/validate-sbom.mjs <sbom.json> [--schema schemas/cyclonedx/bom-1.5.schema.json]
 *
 * The schema file is checked against schemas/cyclonedx/SHA256SUMS before use,
 * so the validator itself cannot be swapped out silently.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const require = createRequire(import.meta.url);
const Ajv = require("ajv");
const ajvMajor = Number(String(require("ajv/package.json").version || "8").split(".")[0]);

const [sbomPath, ...rest] = process.argv.slice(2);
if (!sbomPath) {
  console.error("usage: node scripts/validate-sbom.mjs <sbom.json> [--schema <path>]");
  process.exit(2);
}
const schemaIdx = rest.indexOf("--schema");
const schemaPath = schemaIdx >= 0 ? rest[schemaIdx + 1] : path.join(root, "schemas/cyclonedx/bom-1.5.schema.json");
const schemaBytes = readFileSync(schemaPath);
const digest = createHash("sha256").update(schemaBytes).digest("hex");
const sums = readFileSync(path.join(root, "schemas/cyclonedx/SHA256SUMS"), "utf8");
const pinned = sums.split("\n").find((l) => l.endsWith(path.basename(schemaPath)))?.split(/\s+/)[0] ?? "";
const refsPinned = ["spdx.schema.json", "jsf-0.82.schema.json"].every((name) => {
  const entry = sums.split("\n").find((l) => l.endsWith(name));
  if (!entry) return false;
  return createHash("sha256").update(readFileSync(path.join(path.dirname(schemaPath), name))).digest("hex") === entry.split(/\s+/)[0];
});
const schemaIntegrity = Boolean(pinned) && pinned === digest;

const dir = path.dirname(schemaPath);
const schema = JSON.parse(schemaBytes.toString("utf8"));
const sbom = JSON.parse(readFileSync(sbomPath, "utf8"));
// ajv 8 drops unknown formats; ajv 6 (the version in the lockfile) throws on
// them unless told to ignore — the CycloneDX schema uses several
const ajv = new Ajv(
  ajvMajor >= 8
    ? { allErrors: true, strict: false, validateFormats: false }
    : { allErrors: true, unknownFormats: "ignore" }
);
// the CycloneDX schema $refs these two; both are pinned in SHA256SUMS as well
for (const name of ["spdx.schema.json", "jsf-0.82.schema.json"]) {
  ajv.addSchema(JSON.parse(readFileSync(path.join(dir, name), "utf8")));
}
const validate = ajv.compile(schema);


const out = {
  schema: schema.$id ?? path.basename(schemaPath),
  schemaSha256: digest,
  schemaPinned: pinned,
  schemaIntegrity,
  refsPinned,
  valid: Boolean(validate(sbom)) && schemaIntegrity && refsPinned,
  errors: (validate.errors ?? []).slice(0, 20).map((e) => `${e.instancePath || "/"} ${e.message}`),
};
console.log(JSON.stringify(out, null, 2));
process.exit(out.valid ? 0 : 1);
