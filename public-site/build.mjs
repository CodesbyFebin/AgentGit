import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { version } from "../package.json" with { type: "json" };

const target = "dist/pages";
await mkdir(target, { recursive: true });
const files = {
  "public-site/site.css": "site.css",
  "src/styles/tokens.css": "tokens.css",
  "public/logo.svg": "logo.svg",
  "node_modules/geist/LICENSE.txt": "font-license.txt",
  "node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2": "geist.woff2",
  "node_modules/geist/dist/fonts/geist-mono/GeistMono-Variable.woff2": "geist-mono.woff2",
};
await Promise.all(Object.entries(files).map(([source, name]) => copyFile(source, `${target}/${name}`)));
const html = await readFile("public-site/index.html", "utf8");
await writeFile(`${target}/index.html`, html.replace("__VERSION__", version));
await writeFile(`${target}/.nojekyll`, "");
const result = await Bun.build({ entrypoints: ["public-site/playground.ts"], outdir: target, target: "browser", minify: true });
if (!result.success) throw new AggregateError(result.logs, "Could not build the hash playground");
