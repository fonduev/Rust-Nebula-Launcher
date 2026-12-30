package studio.nebula.v1.module;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import studio.nebula.v1.NebulaConfig;
import java.util.*;

public final class ModuleManager {
    private final NebulaConfig config;
    private final Map<String, NebulaModule> entries = new LinkedHashMap<>();

    public ModuleManager(NebulaConfig config) { this.config = config; }

    public void register(NebulaModule module) {
        String id = module.id();
        if (!id.matches("[a-z0-9_.-]{1,64}") || entries.containsKey(id))
            throw new IllegalArgumentException("Invalid or duplicate module id");
        boolean desired = config.modules.getOrDefault(id, module.enabled());
        if (desired != module.enabled()) module.setEnabled(desired);
        entries.put(id, module);
    }

    public List<NebulaModule> all() { return List.copyOf(entries.values()); }

    public void setEnabled(String id, boolean enabled) {
        var module = Objects.requireNonNull(entries.get(id));
        if (module.enabled() == enabled) return;
        module.setEnabled(enabled);
        config.modules.put(id, module.enabled());
        config.save();
    }

    public void render(DrawContext graphics, RenderTickCounter tick) {
        for (var entry : entries.values())
            if (entry instanceof HudModule hud && entry.enabled()) hud.render(graphics, tick);
    }
}
