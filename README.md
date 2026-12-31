# Nebula Launcher

An independent, open-source Minecraft launcher for Windows and Linux (x86_64) written in **Rust**, **Tauri 2**, and **React 19**.

Website: [https://nebuladevstudios.com/](https://nebuladevstudios.com/)

> **NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.**
> Playing Minecraft requires an official Microsoft account that owns Minecraft Java Edition and complies with the [Minecraft EULA](https://www.minecraft.net/en-us/eula).

## Key Features

- **Native Rust + Tauri 2 engine** with low memory usage and fast startup.
- **Isolated instances** for Vanilla, Fabric, Quilt, Forge, NeoForge, and OptiFine without touching `%APPDATA%/.minecraft`.
- **Microsoft OAuth 2.0 + PKCE** in the system browser (no embedded WebView) with sessions protected by Windows DPAPI or Linux Secret Service (falling back automatically to restricted `0700`/`0600` local storage under `~/.config/nebula-launcher/sessions/` when no unlocked keyring daemon is available).
- **Modrinth browser** with version picker, hash verification, safe `.mrpack`/`.zip` import (zip-slip guarded), and mod quarantine.
- **Worlds, screenshots, and servers**: NBT `level.dat` backups, `options.txt` management, screenshot lightbox, and atomic `servers.dat` editing with live TCP SLP ping.
- **3D Wardrobe & 2D Skin Editor** (`skinview3d`), layered outfits, and public skin lookup.
- **System diagnostics**: live hardware readout (`sysinfo`), crash analyzer (OpenGL/GPU, RAM, duplicate mods), safe cache cleaner, and on-demand Adoptium Temurin Java (8/17/21/25) with SHA-256 verification.
- **Native signed auto-updater** powered by `tauri-plugin-updater` and `tauri-plugin-process` verifying Ed25519 signatures from GitHub Releases.
- **Zero ads, zero telemetry, zero tracking cookies.**

## Modpack workshop

Open **Instancias → Taller** on a Fabric, Forge, NeoForge or Quilt instance. Filter installed mods, switch them on or off, restore quarantined files, import trusted JARs (up to 256 MiB each), or choose a compatible version on Modrinth. Check dependencies separately. Local JARs are executable game code and must come from a trusted source.

While Minecraft is running, a switch for the active instance records a pending change. Toggle it again to cancel. Nebula renames the files after that game process exits, or before the next launch if the launcher closed first. The current game keeps its loaded mods until restart. Pending changes and quarantine files are excluded from ZIP exports.

**Nebula Client (beta)** adds live switches for FPS, coordinates, local time and opt-in mods on compatible Fabric instances. See [installation, supported versions and the module API](client/README.md).

## Development

Install a JDK 17+ on PATH to build the bundled Fabric extension. CI uses JDK 21.

```bash
npm install
npx tsc --noEmit
cargo test --release --offline --manifest-path src-tauri/Cargo.toml
npm run tauri dev
```

## Linux desktop builds

Install the [Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/) plus libdbus-1-dev. The desktop needs xdg-utils and wl-clipboard on Wayland or xclip on X11 to copy screenshots. Secret Service (e.g. GNOME Keyring) is used first when unlocked; otherwise Nebula falls back to `$XDG_CONFIG_HOME/nebula-launcher/sessions/` (`0700` dir / `0600` file). The default game data folder is `$XDG_DATA_HOME/nebula-launcher/Nebula-Minecraft-Sandbox` (normally under `~/.local/share`). Use `NEBULA_SANDBOX_MC_DIR` for a custom location.

The CI workflow runs checks on Windows and Ubuntu 22.04. Pushes to linux-port and manual CI runs also create **unsigned test packages** without publishing a release. The tagged release workflow requires both builds and signs the NSIS and AppImage updater artifacts.

Linux users can run the online-only setup wizard (`NebulaSetup-linux-x86_64`, built on Ubuntu 22.04 for broad `glibc` compatibility; requires no `sudo`, verifies `SHA256SUMS.txt` + Ed25519 signature, and supports `--uninstall`):

```bash
chmod +x NebulaSetup-linux-x86_64 && ./NebulaSetup-linux-x86_64
```

Prefer `.deb` or need restricted-network downloads? Use [Direct downloads](https://github.com/fonduev/Rust-Nebula-Launcher/releases/latest) on GitHub Releases.

## Releases & Verification

Check the latest release for platform availability. Windows installers, Linux AppImage and Debian packages, SHA-256 checksums (`SHA256SUMS.txt`), Ed25519 signatures (`.sig`), and updater manifests (`latest.json`) are published exclusively from [GitHub Releases](https://github.com/fonduev/Rust-Nebula-Launcher/releases).

Verify an installer in PowerShell:

```powershell
Get-FileHash -Algorithm SHA256 .\Nebula.Launcher_*.exe
```

## Build Provenance & Security

Windows installers do not yet use a commercial Authenticode certificate, so Windows SmartScreen may display a preventive warning. Always verify downloads against `SHA256SUMS.txt` and Ed25519 updater signatures (`.sig`) published on GitHub Releases.

### Team Roles & Build Provenance

- **Committers & Reviewers:** [fonduev](https://github.com/fonduev) (repository owner and sole maintainer).
- **Approvers:** [fonduev](https://github.com/fonduev).
- **Build System:** Official Windows release binaries are built exclusively via GitHub Actions (`.github/workflows/release.yml`) from this public GitHub repository (`fonduev/Rust-Nebula-Launcher`). Release signing artifacts (`latest.json`, `.sig`, `SHA256SUMS.txt`) are generated directly inside the automated workflow from tagged commits.

### Privacy Policy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it (such as Microsoft/Mojang authentication, Modrinth downloads, GitHub update checks, or optional Nebula Account social features).

Full privacy details: [https://nebuladevstudios.com/privacy.html](https://nebuladevstudios.com/privacy.html)

## License

Released under the [MIT License](LICENSE).
