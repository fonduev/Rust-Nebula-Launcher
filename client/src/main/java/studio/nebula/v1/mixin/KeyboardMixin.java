package studio.nebula.v1.mixin;

import net.minecraft.client.Keyboard;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.input.KeyInput;
import org.lwjgl.glfw.GLFW;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import studio.nebula.v1.ui.NebulaConfigScreen;

@Mixin(Keyboard.class)
abstract class KeyboardMixin {
    @Inject(method="onKey", at=@At("HEAD"), cancellable=true)
    private void nebula$settings(long window, int action, KeyInput key, CallbackInfo ci) {
        if (action != GLFW.GLFW_PRESS || key.key() != GLFW.GLFW_KEY_RIGHT_SHIFT) return;
        MinecraftClient mc = MinecraftClient.getInstance();
        if (window == mc.getWindow().getHandle() && mc.world != null && mc.player != null
                && mc.currentScreen == null && mc.getOverlay() == null) {
            mc.setScreen(new NebulaConfigScreen(null));
            ci.cancel();
        }
    }
}
