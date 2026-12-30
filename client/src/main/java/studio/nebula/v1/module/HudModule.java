package studio.nebula.v1.module;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

public interface HudModule extends NebulaModule {
    default ModuleCategory category() { return ModuleCategory.HUD; }
    void render(DrawContext graphics, RenderTickCounter tick);
}
