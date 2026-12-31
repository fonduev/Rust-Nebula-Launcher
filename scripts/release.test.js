import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { prepareRelease } from "./release.js";

test("Both native updaters, all four checksums and required signatures", t => {
  const dir = mkdtempSync(join(tmpdir(), "nebula-release-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const src = join(dir, "bundles", "nested");
  const out = join(dir, "out");
  mkdirSync(src, { recursive: true });
  const nsis = "Nebula Launcher_1.0.0_x64-setup.exe";
  const image = "Nebula Launcher_1.0.0_amd64.AppImage";
  const files = ["NebulaSetup.exe", nsis, image, "Nebula.deb", nsis + ".sig"];
  for (const file of files) writeFileSync(join(src, file), file);
  const build = () => prepareRelease(join(dir, "bundles"), out, "owner/repo", "v1.0.0", "1.0.0");
  assert.throws(build, /ENOENT/);
  writeFileSync(join(src, image + ".sig"), "linux-signature\n");
  build();
  const { platforms } = JSON.parse(readFileSync(join(out, "latest.json")));
  assert.ok(platforms["windows-x86_64"].url.endsWith("/Nebula.Launcher_1.0.0_x64-setup.exe"));
  assert.ok(platforms["linux-x86_64"].url.endsWith(".AppImage"));
  assert.equal(platforms["linux-x86_64"].signature, "linux-signature");
  const sums = readFileSync(join(out, "SHA256SUMS.txt"), "utf8").trim().split("\n");
  assert.equal(sums.length, 4);
  for (const line of sums) assert.match(line, /^[0-9a-f]{64}  [\w.-]+$/);
});

test("Includes NebulaSetup-linux-x86_64 in release artifacts and SHA256SUMS when built", t => {
  const dir = mkdtempSync(join(tmpdir(), "nebula-release-linux-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const src = join(dir, "bundles", "nested");
  const out = join(dir, "out");
  mkdirSync(src, { recursive: true });
  const nsis = "Nebula Launcher_1.0.0_x64-setup.exe";
  const image = "Nebula Launcher_1.0.0_amd64.AppImage";
  for (const file of ["NebulaSetup.exe", "NebulaSetup-linux-x86_64", nsis, image, "Nebula.deb"]) {
    writeFileSync(join(src, file), file);
  }
  writeFileSync(join(src, nsis + ".sig"), "win-sig\n");
  writeFileSync(join(src, image + ".sig"), "linux-sig\n");
  prepareRelease(join(dir, "bundles"), out, "owner/repo", "v1.0.0", "1.0.0");
  const sums = readFileSync(join(out, "SHA256SUMS.txt"), "utf8").trim().split("\n");
  assert.equal(sums.length, 5);
  assert.ok(sums.some(l => l.endsWith("  NebulaSetup-linux-x86_64")));
});
