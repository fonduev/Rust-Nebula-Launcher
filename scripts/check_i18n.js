import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Run the site's real dictionary and renderer with a small offline DOM fixture.
const script = readFileSync("docs/assets/js/main.js", "utf8");
const html = readFileSync("docs/download.html", "utf8");
const nodes = new Map([...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, {
  hidden: false, querySelector: () => ({}),
}]));
const context = {
  navigator: { language: "es", platform: "Linux", userAgent: "Linux" },
  document: { getElementById: id => nodes.get(id), querySelectorAll: () => [] },
};
runInNewContext(script.replace("  initLangSwitch();", `
  globalThis.dictionary = I18N;
  globalThis.render = (lang, os, data) => {
    currentLang = lang;
    requestedPlatform = os;
    renderDownloadRelease(data);
  };
  return;`), context);

const { es, en } = context.dictionary;
assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort());
const pages = readdirSync("docs").filter(f => f.endsWith(".html"));
for (const file of pages) {
  const page = readFileSync("docs/" + file, "utf8");
  for (const [, key] of page.matchAll(/data-(?:i18n(?:-html|-alt|-aria)?|title-key|desc-key|linux-key)="([^"]+)"/g)) {
    assert.ok(es[key] && en[key], file + " missing key " + key);
  }
  for (const [, path] of page.matchAll(/(?:href|src)="(?!https?:|#)([^"?#]+)/g)) {
    assert.ok(existsSync("docs/" + path), file + " broken link " + path);
  }
}

const node = id => nodes.get("dl-" + id);
const release = (...files) => ({
  tag_name: "v1.0.0",
  assets: files.map(name => ({
    name, size: 1048576,
    browser_download_url: "https://github.com/fonduev/Rust-Nebula-Launcher/releases/download/v1.0.0/" + name,
  })),
});
const windows = ["NebulaSetup.exe", "Nebula_x64-setup.exe", "SHA256SUMS.txt"];
for (const lang of ["es", "en"]) {
  const render = (os, ...files) => context.render(lang, os, release(...files));
  render("linux", ...windows, "Nebula.AppImage.sig");
  assert.ok(node("platforms").hidden);
  assert.ok(node("primary-btn").href.endsWith("NebulaSetup.exe"));
  assert.ok(node("secondary-btn").href.endsWith("-setup.exe"));
  render("linux", ...windows, "Nebula.AppImage", "Nebula.deb");
  assert.ok(!node("platforms").hidden && !node("chmod").hidden);
  assert.ok(node("primary-btn").href.endsWith(".AppImage"));
  assert.ok(node("secondary-btn").href.endsWith(".deb"));
  render("windows", ...windows, "Nebula.AppImage");
  assert.ok(node("primary-btn").href.endsWith("NebulaSetup.exe"));
  assert.ok(node("chmod").hidden);
  render("linux", ...windows, "Nebula.deb");
  assert.ok(node("primary-btn").href.endsWith(".deb"));
  assert.ok(node("secondary-btn").hidden && node("chmod").hidden);
  context.render(lang, "linux", false);
  assert.ok(node("platforms").hidden && node("checksum-btn").hidden);
  assert.ok(node("primary-btn").href.endsWith("/releases"));
}
console.log(pages.length + " pages, " + Object.keys(es).length + " ES/EN strings and platform checks passed.");
