# Changelog — Nebula Launcher (Rust)

## v0.1.9 — 2026-12-31

- **Política de licencia configurable (`REQUIRE_VERIFIED_LICENSE`).** La comprobación de licencia en `validate_offline_policy` y `ensure_nebula_launch_allowed_with_ownership` queda condicionada a la constante `REQUIRE_VERIFIED_LICENSE` (actualmente `false`).
- **Lanzamiento desbloqueado en el frontend.** `canLaunchNow` en `App.tsx` ya no bloquea el botón de juego por `offlineUnlocked` y actualiza los mensajes de aviso cuando no hay cuenta seleccionada.

## v0.1.8 — 2026-12-30

- **Perfiles Premium e invitado.** Entra con Microsoft o usa un apodo opcional para gestionar instancias y mods. El perfil de invitado no inicia Minecraft ni abre una demo.
- **Juego sin conexión.** Verifica Minecraft Java con Microsoft y descarga tu instancia una vez. Activa el modo sin conexión desde Inicio para conservar tu jugador e inventario.
- **Sesiones en Linux.** Nebula solo guarda sesiones con Secret Service desbloqueado. Los archivos de sesión de versiones anteriores ya no se leen. Puede ser necesario volver a iniciar sesión.

## v0.1.7 — 2026-12-30

- **Asistente gráfico online para Linux (`NebulaSetup-linux-x86_64`):** instalador paso a paso en espacio de usuario (sin `sudo`) con estética Obsidiana & Blanco Puro (`eframe`/`egui` `0.31`, `wayland`/`x11`/`glow`, ES/EN), descarga únicamente desde `releases/latest/download/latest.json` con allowlist estricta de dominios HTTPS de GitHub Releases, doble verificación (`SHA256SUMS.txt` + firma Ed25519 `.sig`/`signature`), accesos directos `.desktop` escapados, iconos `hicolor`, soporte `nebula://` y desinstalador gráfico (`--uninstall`) que conserva los datos del usuario por defecto.
- **Seguridad reforzada en Windows (`NebulaSetup.exe`):** añadida la misma allowlist estricta de dominios HTTPS en cada salto de redirección (`github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`).
- **Página de descarga (`download.html`):** la pestaña Linux ahora ofrece directamente `NebulaSetup-linux-x86_64` con el comando `chmod +x && ./`, botón secundario `.deb`, enlace a `.AppImage`, `SHA256SUMS.txt` y *Descargas directas*.

## v0.1.6 — 2026-12-30

- **Onboarding, guía rápida e importación inicial:** asistente de 3 pasos (`OnboardingModal`) con idioma, apariencia básica, RAM con chips seguros, estado/descarga de Java y carpeta de datos editable; recorrido interactivo por la barra lateral (`SidebarWalkthrough`) y flujo diferido de importación (`Importar ahora` / `Más tarde` + tooltip contextual en `Instancias`).
- **Importador y suite universal de exportación (Windows ↔ Linux):** detección de solo lectura de `.minecraft`, Modrinth App, Prism/MultiMC y CurseForge (lectura de metadatos sin modificar el origen y 9 casillas selectivas). Exportación/importación en streaming en 8 formatos (`.mrpack`, CurseForge `.zip` sin IDs inventados, Prism/MultiMC, `.gdlpack`, Server Pack con vista previa de mods solo-cliente/dudosos y `start.sh` `0o755`, Respaldo portable, Mundo individual y Lista de mods), con validación de nombres reservados, colisiones y symlinks.
- **Taller de mods mejorado:** resolución recursiva de dependencias `required` de Modrinth con detección de ciclos/duplicados, verificación y actualización de mods con respaldo y rollback (`.update-backup/`), y soporte opcional de proxy CurseForge (`NEBULA_CURSEFORGE_PROXY_URL`) sin claves embebidas.
- **Soporte, diagnóstico y limpieza:** botón **Exportar diagnóstico** (`.zip` sanitizado redactando rutas personales, correos, tokens y claves), traductor humano de errores de cierre en consola, instalador de Adoptium Java, limpiador de cachés, controles de cuenta y borrado de datos locales.
- **Autenticación y sesión:** auto-restauración de la última sesión activa al arrancar (`microsoft` / `nebula` / `local`), retorno automático de ventana y deep link `nebula://verified`, página `docs/reset-password.html` y verificación opcional por código OTP de 6 dígitos en `AccountGateView`.
- **Social, servidor destacado y atajos:** switch de privacidad de actividad (`Mostrar qué estoy jugando` / `Oculto`) respetado por Supabase Presence y Discord RPC, bloqueo local de usuarios y migración SQL documentada para reportes (`supabase/migrations/20261230_social_reports.sql`); tarjeta editable de servidor destacado con caché SLP de 60s y paleta rápida **`Ctrl+K` / `Cmd+K`**.
- **Animación de entrada y localización ES/EN:** restaurado el zoom limpio de `SplashIntro` sobre `#09090B` eliminando la barra de carga introducida al restaurar sesión (ahora con único montaje raíz en paralelo y fallback limpio sin barra para sesiones lentas); diccionario `src/i18n/app.ts` validado por `scripts/check_i18n.js` (`417` claves ES/EN: `docs=311`, `app=106`, `MISSING=0`) y logs sanitizados también al exportar paquetes.
- **Ajustes, web y accesibilidad:** Ajustes reorganizados en 4 pestañas, `:focus-visible` en `#FAFAFA`, soporte de `prefers-reduced-motion`, galería accesible rescatada en `docs/` (`workshop.webp`, `client.webp`) y verificación automática de referencias rotas (`DOCS_BROKEN_REFS=0`).

## v0.1.5 — 2026-12-30

- **Paridad Windows ↔ Linux en sesiones:** en Linux se mantiene Secret Service (`keyring`) como primera opción y, cuando no hay daemon o llavero desbloqueado, se usa fallback automático a `~/.config/nebula-launcher/sessions/` (directorio `0700`, archivo `0600`) con aviso discreto en la UI. DPAPI en Windows permanece intacto.
- **Inicio de sesión Microsoft y callback OAuth Obsidiana:** tarjeta Microsoft activada como CTA principal en `AccountGateView`, página local de callback rediseñada en Obsidiana con logo SVG inline y `history.replaceState` para limpiar `?code=`, avisos humanos ES/EN en la UI y diagnóstico HTTP 4xx sanitizado únicamente en `logs/auth-diagnostics.log`.
- **Ajustes y fluidez:** eliminado el micro-congelamiento de scroll en Ajustes (contenedor único `min-h-0` / `overflow-y-auto`, bloqueo de `wheel` en inputs numéricos y selectores, y guardado/diagnóstico en `spawn_blocking`).
- **Web pública:** añadida la página de verificación de correo `docs/verified.html` y actualizada la documentación legal/FAQ (ES/EN) sobre el guardado de sesiones en Linux.

## v0.1.4 — 2026-12-30

- **Taller de mods por instancia** con switches en vivo confirmados, estados pendientes y **Nebula Client** (Fabric opt-in para Minecraft Java 1.21.11 / 26.x).
- **Selector de instancia o versión MC al entrar a un servidor** desde la vista **Servidores** (permite elegir cualquier instancia compatible o versión Vanilla instalada antes de lanzar).
- **Soporte Linux** (Secret Service, runtimes nativos, `.AppImage` y `.deb` publicados junto a Windows en GitHub Releases con `latest.json` dual-platform).
- Pulido adicional en vistas Obsidiana, navegación con teclado (`Escape` y flechas en menús portal), feedback y safeguards de instancias.
- Actualizada la nota de **Windows SmartScreen** con verificación **SHA-256** (`SHA256SUMS.txt`).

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
