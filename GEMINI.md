# Nebula Launcher (Rust + Tauri 2 + React/TS/Tailwind)
- Reescritura de un launcher de Minecraft. Referencia solo lectura:
  Nebula-Launcher-Source (si necesitas una función concreta, léela
  de ahí por ruta, sin explorar todo el árbol).
- Nunca toques %APPDATA%/.minecraft. Prueba solo en
  Nebula-Minecraft-Sandbox.
- Offline solo en debug; en release bloqueado salvo cuenta con
  licencia.
- Tokens siempre en DPAPI, nunca en JSON. Sin API keys en el binario.
- Entorno: stable-x86_64-pc-windows-gnu, cargo test --offline.

## Cómo trabajar
- Haz solo lo que pido; no avances de fase.
- Escribe tests Rust en vez de probar con automatización de UI. Yo
  pruebo la interfaz a mano.
- No repitas pruebas que ya pasaron ni releas archivos sin cambios.
- Si algo falla dos veces, detente y explícame el error.
- Reporte final: máximo 15 líneas (qué hiciste, qué probaste, qué NO).
- Nunca marques como verificado lo que no ejecutaste.
