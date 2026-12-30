package studio.nebula.v1.mixin;

import net.minecraft.client.render.entity.model.EntityModelLayer;
import net.minecraft.client.render.entity.model.EntityModelLayers;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Accessor;

// Yarn build 6 gives the slim body and slim equipment fields the same name.
// Resolve the body by descriptor without touching the equipment layers.
@Mixin(EntityModelLayers.class)
public interface SlimLayer {
    @Accessor("PLAYER_SLIM")
    static EntityModelLayer nebula$getSlim() { throw new AssertionError(); }
}
