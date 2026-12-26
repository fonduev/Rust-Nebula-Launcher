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

## Definición de "completado"
Una fase NO está completa solo porque los tests unitarios pasan.
Antes de decir que algo está listo, para CADA función nueva que
interactúe con el sistema real (lanzar procesos, red, archivos,
ventanas, tray, instancias múltiples), debes:
1. Ejecutarla de verdad, no simulada ni con datos mock.
2. Confirmar con evidencia concreta (salida de consola, contenido de
   archivo, proceso corriendo) que hizo lo esperado.
3. Si algo requiere mi cuenta o algo que no puedes tener (login
   Microsoft, servidor real), dilo explícitamente como pendiente, no
   lo saltes en silencio.

No te detengas a preguntarme si continuar entre estos pasos dentro de
una misma fase: termina la verificación completa tú solo y preséntame
un único reporte al final con todo lo que se hizo, se probó, y lo que
quedó pendiente de verdad (con la razón).
