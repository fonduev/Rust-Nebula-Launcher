import rawChangelog from "../../CHANGELOG.md?raw";

export const MINECRAFT_OFFICIAL_URL = "https://www.minecraft.net/";
export const MINECRAFT_EULA_URL = "https://www.minecraft.net/es-es/eula";
export const GITHUB_REPO_URL = "https://github.com/fonduev/Rust-Nebula-Launcher";
export const GITHUB_ISSUES_URL = "https://github.com/fonduev/Rust-Nebula-Launcher/issues";
// Aún no hay invitación de servidor de Discord configurada.
// Cuando exista una URL válida (https://discord.gg/...), pégala aquí para mostrar el botón en Ajustes.
export const DISCORD_INVITE_URL: string | null = null;

export interface ChangelogRelease {
  heading: string;
  items: string[];
}

export function parseChangelog(markdown: string): ChangelogRelease[] {
  const releases: ChangelogRelease[] = [];
  let current: ChangelogRelease | null = null;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("## ")) {
      if (current) releases.push(current);
      current = { heading: line.slice(3).trim(), items: [] };
    } else if (current && line.startsWith("- ")) {
      current.items.push(
        line
          .slice(2)
          .trim()
          .replace(/\*\*/g, "")
          .replace(/`/g, "")
      );
    }
  }
  if (current) releases.push(current);
  return releases;
}

export const CHANGELOG_RELEASES: ChangelogRelease[] = parseChangelog(rawChangelog);
