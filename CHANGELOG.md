# Changelog — Nebula Launcher (Rust)

## v0.1.4 — 2026-12-30

- **Taller de mods por instancia** con switches en vivo confirmados, estados pendientes y **Nebula Client** (Fabric opt-in para Minecraft Java 1.21.11 / 26.x).
- **Selector de instancia o versión MC al entrar a un servidor** desde la vista **Servidores** (permite elegir cualquier instancia compatible o versión Vanilla instalada antes de lanzar).
- **Soporte Linux** (Secret Service, runtimes nativos, `.AppImage` y `.deb` publicados junto a Windows en GitHub Releases con `latest.json` dual-platform).
- Pulido adicional en vistas Obsidiana, navegación con teclado (`Escape` y flechas en menús portal), feedback y safeguards de instancias.
- Retirados los avisos de SignPath y actualizada la nota de **Windows SmartScreen** con verificación **SHA-256** (`SHA256SUMS.txt`).

## v0.1.3 — 2026-12-29

- Instalador personalizado **NebulaSetup.exe** (Win32 + GDI+, estética Obsidiana, pantalla de bienvenida con términos y selector de carpeta, verificación de firma **Ed25519** e instalación silenciosa `/S`).
- Rediseño completo **Obsidiana & Blanco Puro** (`#09090B`, `#111113`, `#1F1F23`, `#FAFAFA`) en todo el launcher y en `NebulaSetup.exe`.
- Nueva arquitectura de navegación con **sidebar izquierdo** (`64px`), barra de ventana frameless minimalista, split-button en Inicio y menús `⋯` en portal para limpiar las tarjetas.
- Nuevo logo hexagonal unificado (con transparencia real) en el launcher, `NebulaSetup.exe`, paquete NSIS (`installerIcon` / `uninstallerIcon`) y la web `nebuladevstudios.com`.
- Animación de entrada **SplashIntro** GPU-accelerated (`780 ms`, zoom-through del logo sin flash blanco, soporte `prefers-reduced-motion` y toggle en Ajustes).
- Capturas actualizadas en `docs/` (`1400×875` WebP) mostrando el nuevo diseño Obsidiana y sidebar.

## v0.1.2 — 2026-12-29

- Auto-actualizador nativo de **Tauri 2** (`tauri-plugin-updater` + `tauri-plugin-process`) con verificación de firma **Ed25519**, barra de progreso real (`chunkLength / contentLength`), banner no intrusivo al iniciar y reinicio controlado (`relaunch()`).
- Workflow de Release (`.github/workflows/release.yml`) firmado en CI con publicación automática de `Nebula.Launcher_0.1.2_x64-setup.exe`, firma `.sig`, `SHA256SUMS.txt` y `latest.json` (`windows-x86_64`).
- Licencia MIT (`LICENSE`) y documentación de verificación SHA-256 en `README.md` y `docs/download.html`.
- Pulido de marca para revisión de Mojang: Hero H1 actualizado a launcher independiente, `"Buscar skin por usuario"` en Armario 3D, limpieza de `"(Contrato Proxy)"` en Explorar y eliminación de `"ejemplo offline/dev"`.

## v0.1.1 — 2026-12-29

- Cumplimiento Mojang: en compilaciones **release**, `launch_game_flow` ahora exige una cuenta Microsoft verificada con licencia de Minecraft tanto para modo local como para Nebula Account (con tests de regresión).
- Cumplimiento y textos legales: aviso oficial de marca en `LegalModal`, `AccountGateView` y `SettingsView`, referencia explícita al EULA de Minecraft y aclaración de que Nebula Account es un perfil complementario opcional.
- Ajustes y GPU: `gpu_high_perf` pasa a `false` por defecto (consentimiento explícito antes de escribir en `DirectX\UserGpuPreferences`), nota explicativa junto al toggle y controles **Desactivar / Desinstalar** para Mesa3D.
- Corrección: el panel **Perfil de Nebula Account** ahora muestra y edita la cuenta Nebula activa según `activeAccountId`.
- Auth Microsoft: corregidos los endpoints OAuth a `/consumers/oauth2/v2.0/*` y servidor loopback dual-stack (`127.0.0.1` + `::1`) resistente a conexiones vacías o rutas no-OAuth.
- Interfaz y Social: rediseño cálido redondeado (`Space Grotesk`, grano sutil, constelaciones), pantalla de acceso standalone, Social conectado a Supabase Realtime con RLS y enlaces externos verificados con `tauri-plugin-opener`.
- Web pública: sitio multipágina bilingüe ES/EN en `docs/` (`nebuladevstudios.com`) sin anuncios, sin analítica y sin cookies de rastreo.

## v0.1.0 — 2026-12-26

- Lanzamiento inicial reescrito en **Rust + Tauri 2 + React 19**.
- Tema único Galaxia con 4 fondos y visor 3D de skins (`skinview3d`).
- Lanzamiento aislado en entorno sandbox con soporte Vanilla, Fabric, Quilt, Forge, NeoForge y OptiFine (experimental).
- Explorador de mods y modpacks (Modrinth API v2, contrato de proxy CurseForge sin API key, `.mrpack`, `.zip` y códigos de compartir).
- Gestión de mundos (`level.dat` NBT + backups `.zip`), `options.txt` con preset de FPS, capturas (portapapeles y subida a `catbox.moe`) y ping SLP para `servers.dat`.
- Armario 3D con compositor de ropa (`catalog.json`), carga local PNG y obtención de skins públicas desde Mojang.
- Estadísticas locales (`stats.json` + hardware con `sysinfo`), limpiador seguro de caché/temporales, bandeja del sistema, instancia única con `--launch-instance` y migración segura desde Electron.
- Comprobación de actualizaciones conectada a GitHub Releases API (`releases/latest`) y bóveda de tokens con Windows DPAPI.
