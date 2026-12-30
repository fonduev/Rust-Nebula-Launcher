package studio.nebula.v1.mixin;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.SplashOverlay;
import net.minecraft.client.texture.*;
import net.minecraft.resource.ResourceReload;
import net.minecraft.util.Util;
import org.spongepowered.asm.mixin.*;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import studio.nebula.v1.NebulaClient;
import studio.nebula.v1.ui.Loading;

@Mixin(SplashOverlay.class)
abstract class SplashMixin {
    @Shadow @Final private MinecraftClient client;
    @Shadow @Final private ResourceReload reload;
    @Shadow private long reloadStartTime;
    @Shadow private long reloadCompleteTime;
    @Unique private final Loading nebula$loading = new Loading();

    @Inject(method="init", at=@At("TAIL"))
    private static void nebula$texture(TextureManager textures, CallbackInfo ci) {
        Loading.init(textures);
    }

    // Vanilla tick owns completion, errors, recovery and screen initialization.
    @Inject(method="render", at=@At("HEAD"), cancellable=true)
    private void nebula$frame(DrawContext g, int mx, int my, float tick, CallbackInfo ci) {
        if (!Loading.ready()) return;
        long now = Util.getMeasuringTimeMs();
        if (reloadStartTime == -1) reloadStartTime = now;
        long elapsed = reloadCompleteTime < 0 ? -1 : Math.max(0, now-reloadCompleteTime);
        boolean zoom = NebulaClient.CONFIG.splashZoomEnabled;
        long duration = zoom ? 680 : 160;
        if (elapsed >= 0 && client.currentScreen != null)
            client.currentScreen.renderWithTooltip(g, mx, my, tick);
        if (elapsed >= duration) {
            if (client.getOverlay() == (Object)this) client.setOverlay(null);
        } else {
            nebula$loading.draw(g, now, reload.getProgress(), elapsed, duration, zoom);
        }
        ci.cancel();
    }
}
