# Nebula Client v1 · Minecraft Java 1.21.11

## Instalación

Usa Java 21 y Fabric Loader 0.20.1. El único archivo de distribución es `build/libs/nebula-client-1.21.11.jar` tras compilar. El JAR incluye el proveedor de recursos de Fabric y su base, necesarios para que Minecraft cargue la tipografía y el emblema. No hace falta instalar Fabric API, Cloth Config ni Mod Menu.

En una instancia Fabric 1.21.11 con el juego cerrado, usa **Taller → Mods → Importar .jar** o la opción de inyección descrita abajo. Usa una sola copia. El botón **Instalar cliente** de la beta del taller instala el puente anterior, que comparte el identificador `nebula_client`. Desactiva esa copia antes de probar v1.

- Abre **Configuración de Nebula** desde Inicio o pulsa **Shift derecho** dentro de una partida, con las demás pantallas cerradas.
- **Apariencia** permite cambiar entre Geist y Minecraft, el zoom de entrada, el emblema de inventarios y la oscuridad del panorama. Se guarda en `config/nebula-client.json` dentro de la instancia. El idioma sigue el del juego.
- **Módulos** empieza vacío. Un complemento futuro puede registrar una implementación de `NebulaModule` en el punto de entrada `nebula_modules`. Los módulos HUD usan `HudModule`. El administrador aplica los cambios en vivo y conserva su estado por identificador. Instalar o retirar archivos JAR requiere reiniciar.

## Compilar y comprobar

Desde el directorio `client/`, usa JDK 21, Gradle 9.2.1, Fabric Loom 1.14.10 y Yarn 1.21.11+build.6. En Windows sustituye `./gradlew` por `.\gradlew.bat`.

```sh
./gradlew -q --console=plain build
./gradlew -q --console=plain runClient
./gradlew -q --console=plain prodClient
```

Cierra cada sesión antes de abrir la siguiente. La [tarea de producción de Loom](https://docs.fabricmc.net/develop/loom/production-run-tasks) pasa el JAR remapeado a Fabric Loader mediante `fabric.addMods`. Prueba el menú, el recetario, el cambio de fuente y la persistencia. Las cuentas locales de pruebas no validan Realms ni las capas vinculadas a una cuenta.

## Inyección opcional desde el launcher

En [launcher.rs](../src-tauri/src/core/launcher.rs), `extra_jvm_flags` se construye justo antes de preparar el agente de skins y de llamar a `build_game_command_args`. El parámetro debe añadirse como un único argumento de JVM, antes de la clase principal. Para una futura opción por instancia, comprueba la preferencia, el cargador, la versión, el archivo y la ausencia de otra copia activa.

```rust
let jar = data_dir.join("nebula-client.jar");
if use_nebula_client && target.loader == "fabric" && target.mc_version == "1.21.11"
    && jar.is_file() && !already_installed {
    extra_jvm_flags.push(format!("-Dfabric.addMods={}", jar.display()));
}
```

El ejemplo es para el punto de integración. Evita el campo global `jvm_args_raw` para esta opción porque se divide por espacios y se aplica también a otros perfiles. El launcher sigue arrancando sin la extensión.

El emblema procede de `src-tauri/icons/logo-master.png`. El generador `java tools/Emblem.java ../src-tauri/icons/logo-master.png` crea las dos texturas blancas en `assets/nebula_client/textures/gui/`. [Geist Medium](https://github.com/vercel/geist-font) se distribuye con su licencia OFL en `LICENSE-Geist.txt`.

---

## Legacy launcher bridge (beta)

Optional client-only Fabric extension for Nebula Launcher. Targets Minecraft Java 1.21.11 and the 26.x naming scheme. Use Fabric Loader 0.18 or newer, the Java runtime required by your Minecraft release and a matching [Fabric API](https://docs.fabricmc.net/develop/rendering/hud) for the HUD. New game builds may change rendering APIs. Unsupported HUD versions leave the other registered modules available.

1. Close the instance. Open **Instancias → Taller → Nebula Client → Instalar cliente**. Use the Fabric API search if needed.
2. Start that instance from Nebula with your licensed account. Open the same panel while playing.
3. Switch FPS, block coordinates, the clock or supported third-party modules. **En vivo** requires a fresh reply from the launched process. Each row distinguishes the saved preference from the confirmed state.
4. Ordinary JARs and mixins need a restart. Disable the entire client from **Mods** and restart to remove its hooks.

## Adding an opt-in mod

Compile against nebula-client.jar as a provided dependency. Declare a dependency on nebula_client and register a public class with a zero-argument constructor in your mod's fabric.mod.json. Do not bundle a second copy of the client.

```json
{
  "entrypoints": { "nebula_live": ["com.example.MyIndicator"] },
  "depends": { "nebula_client": ">=0.1.0" }
}
```

```java
package com.example;
import studio.nebula.client.LiveModule;

public final class MyIndicator implements LiveModule {
    public static volatile boolean visible = true;
    public String id() { return "example.indicator"; }
    public String title() { return "My indicator"; }
    public boolean enabled() { return visible; }
    public void setEnabled(boolean value) { visible = value; }
}
```

Read the flag in your existing render callback. Use a unique lowercase identifier (1–64 letters, digits, dots, underscores or hyphens). Keep callbacks fast and reversible on the game thread. Return actual state from enabled(). Do not change world data, unload classes or repeat registrations. Only install trusted mods.

The worker reads per-instance .nebula-client/settings.tsv and publishes .nebula-client/session.tsv locally. These contain identifiers, labels, switches, process ID and HUD capability. No network listener, account data or game assets are needed. The launcher ignores replies from other processes or older than six seconds.

## Build and test from this directory

Use a JDK 17 or newer. The launcher build embeds the resulting JAR. Players do not need a compiler.

```sh
mkdir out
java Build.java out
javac --release 17 -encoding UTF-8 -d out LiveModule.java Switchboard.java Test.java
java -cp out studio.nebula.client.Test
```

The test uses a queued executor and a sample mod. It does not start Minecraft. For an in-game smoke test, check the three indicators while moving in a world, toggle each twice, verify a compatible mod and restart the instance to check saved preferences.
