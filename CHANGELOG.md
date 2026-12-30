# Changelog — Nebula Launcher (Rust)

## v0.1.2 — 2026-12-29

- Auto-actualizador nativo de **Tauri 2** (`tauri-plugin-updater` + `tauri-plugin-process`) con verificación de firma **Ed25519**, barra de progreso real (`chunkLength / contentLength`), banner no intrusivo al iniciar y reinicio controlado (`relaunch()`).
- Workflow de Release (`.github/workflows/release.yml`) firmado en CI con publicación automática de `Nebula.Launcher_0.1.2_x64-setup.exe`, firma `.sig`, `SHA256SUMS.txt` y `latest.json` (`windows-x86_64`).
- Preparación para firma gratuita de **SignPath Foundation**: añadidos `LICENSE` (MIT), sección **Code Signing Policy** en `README.md` y aviso bilingüe ES/EN en `docs/download.html`.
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
