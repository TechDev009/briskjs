// The gallery bundles redistribute third-party code, and their licences require the notices to go with it.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const PACKAGE_DIR = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/;

export function writeNotices(file, metafiles) {
  const found = new Map();
  for (const metafile of metafiles) {
    for (const input of Object.keys(metafile.inputs)) {
      const dir = PACKAGE_DIR.exec(input)?.[0];
      if (dir === undefined) continue;
      const root = resolve(dir);
      const { name, version, license } = JSON.parse(
        readFileSync(join(root, "package.json"), "utf8"),
      );
      const text = readdirSync(root)
        .filter((entry) => /^(licen[cs]e|copying|notice)/i.test(entry))
        .sort()
        .map((entry) => readFileSync(join(root, entry), "utf8").trim())
        .join("\n\n");
      found.set(
        `${name}@${version}`,
        `${name} ${version} (${license ?? "no licence field"})\n\n${text || "The package ships no licence file."}`,
      );
    }
  }
  const body = [...found.keys()].sort().map((key) => found.get(key));
  writeFileSync(
    file,
    `Third-party software bundled into this directory.\n\n${body.join(`\n\n${"-".repeat(72)}\n\n`)}\n`,
  );
  return found.size;
}
