# Nebula Client (beta)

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
