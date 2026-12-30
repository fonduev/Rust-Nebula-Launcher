package studio.nebula.v1.mixin;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.hud.InGameHud;
import net.minecraft.client.render.RenderTickCounter;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import studio.nebula.v1.NebulaClient;

@Mixin(InGameHud.class)
abstract class HudMixin {
    @Inject(method="render", at=@At("TAIL"))
    private void nebula$modules(DrawContext ctx, RenderTickCounter tick, CallbackInfo ci) {
        if (!MinecraftClient.getInstance().options.hudHidden) NebulaClient.MODULES.render(ctx,tick);
    }
}
