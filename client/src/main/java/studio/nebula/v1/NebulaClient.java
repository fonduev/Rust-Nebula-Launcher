package studio.nebula.v1;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.loader.api.FabricLoader;
import studio.nebula.v1.module.ModuleManager;
import studio.nebula.v1.module.NebulaModule;

public final class NebulaClient implements ClientModInitializer {
    public static final NebulaConfig CONFIG = NebulaConfig.load();
    public static final ModuleManager MODULES = new ModuleManager(CONFIG);

    @Override public void onInitializeClient() {
        for (var module : FabricLoader.getInstance().getEntrypoints("nebula_modules", NebulaModule.class))
            MODULES.register(module);
        CONFIG.save();
    }
}
