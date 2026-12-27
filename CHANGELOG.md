# Changelog — Nebula Launcher (Rust)

## Sin publicar (próximo release)

- Seguridad: restaurado el bloqueo del modo offline en compilaciones release sin cuenta Microsoft verificada (`launch_game_flow` + test de regresión).
- Interfaz: pantalla de acceso (`AccountGateView`) ahora es standalone sin barra de navegación superior y con controles de ventana propios.
- Interfaz: navegación reorganizada en clusters **Jugar** y **Comunidad** con **Ajustes** aislado, indicador único de cuenta en `TopNav`, diagnóstico del sistema movido a Ajustes y alcance explícito de **Servidores por instancia**.
- Interfaz: corregido el badge `RUST · RELEASE` (`whitespace-nowrap`) y el campo `Flags JVM adicionales` ahora es multilínea sin recorte.
- Cuentas Nebula: integración con Supabase Auth, `nebula_profiles` (clave `user_id`, UUID offline estable y soporte retrocompatible `skin_model`), subida de skin a Storage `nebula-skins` e inyección de `nebula-skin-agent.jar` únicamente para cuentas Nebula.
- Confianza y legal: aviso de no afiliación con Mojang/Microsoft, modal de Términos de Servicio y Política de Privacidad, aceptación obligatoria en el registro de Nebula Account, enlace a Reportar un problema (GitHub Issues) y registro de cambios.

## v0.1.0 — 2026-12-26

- Lanzamiento inicial reescrito en **Rust + Tauri 2 + React 19**.
- Tema único Galaxia con 4 fondos y visor 3D de skins (`skinview3d`).
- Lanzamiento aislado en entorno sandbox con soporte Vanilla, Fabric, Quilt, Forge, NeoForge y OptiFine (experimental).
- Explorador de mods y modpacks (Modrinth API v2, contrato de proxy CurseForge sin API key, `.mrpack`, `.zip` y códigos de compartir).
- Gestión de mundos (`level.dat` NBT + backups `.zip`), `options.txt` con preset de FPS, capturas (portapapeles y subida a `catbox.moe`) y ping SLP para `servers.dat`.
- Armario 3D con compositor de ropa (`catalog.json`), carga local PNG y obtención de skins públicas desde Mojang.
- Estadísticas locales (`stats.json` + hardware con `sysinfo`), limpiador seguro de caché/temporales, bandeja del sistema, instancia única con `--launch-instance` y migración segura desde Electron.
- Comprobación de actualizaciones conectada a GitHub Releases API (`releases/latest`) y bóveda de tokens con Windows DPAPI.
