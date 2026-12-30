package studio.nebula.client;

import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.Executor;

public final class NebulaClient {
    private NebulaClient() {}

    public static void initialize() {
        try {
            Class<?> api = Class.forName("net.fabricmc.loader.api.FabricLoader");
            Object loader = api.getMethod("getInstance").invoke(null);
            Path base = (Path) api.getMethod("getGameDir").invoke(loader);
            boolean mapped;
            Class<?> type;
            try {
                type = Class.forName("net.minecraft.class_310");
                mapped = true;
            } catch (ClassNotFoundException e) {
                type = Class.forName("net.minecraft.client.Minecraft");
                mapped = false;
            }
            Object game = type.getMethod(mapped ? "method_1551" : "getInstance").invoke(null);
            List<LiveModule> modules = new ArrayList<>();
            String hud = "ready";
            try {
                Overlay overlay = new Overlay(type, game, mapped);
                overlay.register();
                modules.addAll(overlay.modules());
            } catch (ClassNotFoundException e) {
                hud = "missing";
            } catch (ReflectiveOperationException | RuntimeException | LinkageError e) {
                hud = "unsupported";
                System.err.println("[Nebula] Unsupported HUD interface: " + e);
            }
            try {
                Object entries = api.getMethod("getEntrypoints", String.class, Class.class)
                        .invoke(loader, "nebula_live", LiveModule.class);
                if (entries instanceof List<?> list)
                    for (var entry : list) if (entry instanceof LiveModule mod) modules.add(mod);
            } catch (ReflectiveOperationException | LinkageError e) {
                System.err.println("[Nebula] Skipping incompatible third-party entrypoints.");
            }
            new Switchboard(base.resolve(".nebula-client"), (Executor) game, modules, hud).start();
        } catch (ReflectiveOperationException | RuntimeException | LinkageError e) {
            System.err.println("[Nebula] Live modules unavailable: " + e);
        }
    }
}
