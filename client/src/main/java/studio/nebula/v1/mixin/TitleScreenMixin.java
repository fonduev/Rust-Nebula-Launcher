package studio.nebula.v1.mixin;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.TitleScreen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyVariable;
import studio.nebula.v1.ui.NebulaTitleScreen;

/** Handle both explicit title requests and the title assigned by setScreen(null). */
@Mixin(MinecraftClient.class)
abstract class TitleScreenMixin {
    @Unique private Screen nebula$replace(Screen next) {
        if (next != null && next.getClass() == TitleScreen.class && !((MinecraftClient)(Object)this).isDemo())
            return new NebulaTitleScreen();
        return next;
    }

    @ModifyVariable(method = "setScreen", at = @At("HEAD"), argsOnly = true)
    private Screen nebula$requested(Screen next) { return nebula$replace(next); }

    @ModifyVariable(method = "setScreen", at = @At("STORE"), argsOnly = true)
    private Screen nebula$assigned(Screen next) { return nebula$replace(next); }
}
