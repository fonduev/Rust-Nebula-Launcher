package studio.nebula.v1.mixin;

import net.minecraft.client.gui.render.PlayerSkinGuiElementRenderer;
import net.minecraft.client.gui.render.SpecialGuiElementRenderer;
import net.minecraft.client.gui.render.state.special.PlayerSkinGuiElementRenderState;
import net.minecraft.client.render.OverlayTexture;
import net.minecraft.client.render.VertexConsumerProvider;
import net.minecraft.client.util.math.MatrixStack;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import studio.nebula.v1.ui.PlayerPreview;

@Mixin(PlayerSkinGuiElementRenderer.class)
abstract class SkinCapeMixin extends SpecialGuiElementRenderer<PlayerSkinGuiElementRenderState> {
    protected SkinCapeMixin(VertexConsumerProvider.Immediate consumers) { super(consumers); }

    @Inject(method = "render(Lnet/minecraft/client/gui/render/state/special/PlayerSkinGuiElementRenderState;Lnet/minecraft/client/util/math/MatrixStack;)V",
        at = @At(value = "INVOKE", target = "Lnet/minecraft/client/render/VertexConsumerProvider$Immediate;draw()V"))
    private void nebula$cape(PlayerSkinGuiElementRenderState state, MatrixStack stack, CallbackInfo ci) {
        if (state.playerModel() instanceof PlayerPreview.Model preview && preview.cape != null) {
            var layer = preview.cloak.getLayer(preview.cape);
            preview.cloak.render(stack, vertexConsumers.getBuffer(layer), 0xF000F0, OverlayTexture.DEFAULT_UV);
        }
    }
}
