# Nebula Launcher

An independent, open-source Minecraft launcher for Windows written in **Rust**, **Tauri 2**, and **React 19**.

Website: [https://nebuladevstudios.com/](https://nebuladevstudios.com/)

> **NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.**
> Playing Minecraft requires an official Microsoft account that owns Minecraft Java Edition and complies with the [Minecraft EULA](https://www.minecraft.net/en-us/eula).

## Key Features

- **Native Rust + Tauri 2 engine** with low memory usage and fast startup.
- **Isolated instances** for Vanilla, Fabric, Quilt, Forge, NeoForge, and OptiFine without touching `%APPDATA%/.minecraft`.
- **Microsoft OAuth 2.0 + PKCE** in the system browser (no embedded WebView) with tokens encrypted locally via Windows DPAPI.
- **Modrinth browser** with version picker, hash verification, safe `.mrpack`/`.zip` import (zip-slip guarded), and mod quarantine.
- **Worlds, screenshots, and servers**: NBT `level.dat` backups, `options.txt` management, screenshot lightbox, and atomic `servers.dat` editing with live TCP SLP ping.
- **3D Wardrobe & 2D Skin Editor** (`skinview3d`), layered outfits, and public skin lookup.
- **System diagnostics**: live hardware readout (`sysinfo`), crash analyzer (OpenGL/GPU, RAM, duplicate mods), safe cache cleaner, and on-demand Adoptium Temurin Java (8/17/21/25) with SHA-256 verification.
- **Native signed auto-updater** powered by `tauri-plugin-updater` and `tauri-plugin-process` verifying Ed25519 signatures from GitHub Releases.
- **Zero ads, zero telemetry, zero tracking cookies.**

## Development

```bash
npm install
npx tsc --noEmit
cargo test --release --offline --manifest-path src-tauri/Cargo.toml
npm run tauri dev
```

## Releases & Verification

Official Windows installers, SHA-256 checksums (`SHA256SUMS.txt`), Ed25519 signatures (`.sig`), and updater manifests (`latest.json`) are published exclusively from [GitHub Releases](https://github.com/fonduev/Rust-Nebula-Launcher/releases).

Verify an installer in PowerShell:

```powershell
Get-FileHash -Algorithm SHA256 .\Nebula.Launcher_*.exe
```

## Code Signing Policy

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/) *(application in progress)*.

### Team Roles & Build Provenance

- **Committers & Reviewers:** [fonduev](https://github.com/fonduev) (repository owner and sole maintainer).
- **Approvers:** [fonduev](https://github.com/fonduev).
- **Build System:** Official Windows release binaries are built exclusively via GitHub Actions (`.github/workflows/release.yml`) from this public GitHub repository (`fonduev/Rust-Nebula-Launcher`). Release signing artifacts (`latest.json`, `.sig`, `SHA256SUMS.txt`) are generated directly inside the automated workflow from tagged commits.

### Privacy Policy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it (such as Microsoft/Mojang authentication, Modrinth downloads, GitHub update checks, or optional Nebula Account social features).

Full privacy details: [https://nebuladevstudios.com/privacy.html](https://nebuladevstudios.com/privacy.html)

## License

Released under the [MIT License](LICENSE).
