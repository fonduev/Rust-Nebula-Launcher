import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const docsDir = path.join(__dirname, "..", "docs");
const htmlFiles = fs.readdirSync(docsDir).filter((f) => f.endsWith(".html"));
let broken = 0;

for (const file of htmlFiles) {
  const fullPath = path.join(docsDir, file);
  const html = fs.readFileSync(fullPath, "utf8");
  const re = /(?:href|src)="([^"#?]+)(?:[?#][^"]*)?"/g;
  let match;
  while ((match = re.exec(html)) !== null) {
    const ref = match[1].trim();
    if (!ref || /^(https?:|mailto:|data:|javascript:|nebula:)/i.test(ref)) {
      continue;
    }
    const target = path.join(docsDir, ref);
    if (!fs.existsSync(target)) {
      console.error(`BROKEN REF in docs/${file}: ${ref}`);
      broken++;
    }
  }
}

console.log(`DOCS_BROKEN_REFS=${broken}`);
if (broken > 0) process.exit(1);
