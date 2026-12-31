import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function prepareRelease(source, destination, repo, tag, version) {
  if (tag !== "v" + version) throw new Error("Tag does not match tauri.conf.json");
  const paths = readdirSync(source, { recursive: true }).map(p => join(source, p))
    .filter(p => statSync(p).isFile());
  function one(pattern) {
    const matches = paths.filter(path => pattern.test(basename(path)));
    if (matches.length !== 1 || !statSync(matches[0]).size) {
      throw new Error("Expected one nonempty file matching " + pattern);
    }
    return matches[0];
  }
  const setup = one(/^NebulaSetup\.exe$/);
  const linuxSetups = paths.filter(path => /^NebulaSetup-linux-x86_64$/.test(basename(path)));
  if (linuxSetups.length > 1) throw new Error("Expected at most one NebulaSetup-linux-x86_64");
  const nsis = one(/_x64-setup\.exe$/);
  const image = one(/\.AppImage$/);
  const deb = one(/\.deb$/);
  const sums = [];
  mkdirSync(destination, { recursive: true });
  function stage(path) {
    const name = basename(path).replaceAll(" ", ".");
    if (!/^[\w.-]+$/.test(name)) throw new Error("Invalid release asset name");
    copyFileSync(path, join(destination, name));
    return name;
  }
  const assets = [setup, ...linuxSetups, nsis, image, deb];
  for (const path of assets) {
    const name = stage(path);
    sums.push(createHash("sha256").update(readFileSync(path)).digest("hex") + "  " + name);
  }
  function signed(path) {
    const file = path + ".sig";
    const signature = readFileSync(file, "utf8").trim();
    if (!signature) throw new Error("Missing signature for " + basename(path));
    const name = stage(file).slice(0, -4);
    return { signature, url: "https://github.com/" + repo + "/releases/download/" + tag + "/" + name };
  }
  const manifest = {
    version, notes: "Nebula Launcher " + tag, pub_date: new Date().toISOString(),
    platforms: { "windows-x86_64": signed(nsis), "linux-x86_64": signed(image) },
  };
  writeFileSync(join(destination, "latest.json"), JSON.stringify(manifest, null, 2) + "\n");
  writeFileSync(join(destination, "SHA256SUMS.txt"), sums.join("\n") + "\n");
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { version } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  prepareRelease("artifacts", "release", process.env.GITHUB_REPOSITORY, process.env.GITHUB_REF_NAME, version);
}
