package studio.nebula.v1.ui;

import java.util.function.Supplier;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.model.ModelPart;
import net.minecraft.client.render.entity.model.*;
import net.minecraft.entity.player.PlayerSkinType;
import net.minecraft.entity.player.SkinTextures;
import net.minecraft.util.Identifier;

/** Own models only. Never change the player's entity or the shared inventory preview. */
public final class PlayerPreview {
    public static final class Model extends PlayerEntityModel {
        public final PlayerCapeModel cloak;
        public Identifier cape;
        Model(LoadedEntityModels layers, boolean slim) {
            super(layers.getModelPart(slim ? studio.nebula.v1.mixin.SlimLayer.nebula$getSlim() : EntityModelLayers.PLAYER), slim);
            cloak = new PlayerCapeModel(layers.getModelPart(EntityModelLayers.PLAYER_CAPE));
        }
    }

    private final Model slim, classic;
    private final Supplier<SkinTextures> skin;
    private double angle = -14, velocity, time;
    private long previous;
    private boolean dragging;
    private int left, top, right, bottom;

    public PlayerPreview(MinecraftClient client) {
        var layers = client.getLoadedEntityModels();
        slim = new Model(layers, true);
        classic = new Model(layers, false);
        skin = client.getSkinProvider().supplySkinTextures(client.getGameProfile(), false);
    }

    public boolean begin(double x, double y) {
        dragging = x > left && x < right && y > top && y < bottom;
        if (dragging) velocity = 0;
        return dragging;
    }

    public boolean drag(double delta) {
        if (!dragging) return false;
        angle += 1.25 * delta;
        velocity = Math.clamp(delta * 45, -320, 320);
        return true;
    }

    public void release() { dragging = false; }

    public void draw(DrawContext ctx, int mx, int my, int cx, int cy, int width, int height) {
        long now = System.nanoTime();
        double dt = previous == 0 ? 0 : Math.min(.08, (now-previous)*1e-9);
        previous = now;
        time += dt;
        if (!dragging) {
            angle += velocity * dt;
            velocity *= Math.exp(-6*dt);
        }
        SkinTextures textures = skin.get();
        Model model = textures.model() == PlayerSkinType.SLIM ? slim : classic;
        model.cape = textures.cape() == null ? null : textures.cape().texturePath();
        float stride = (float)Math.sin(time * 3.35);
        float breath = (float)Math.sin(time * 1.9);
        float lookX = Math.clamp((mx-cx)*.0023f, -.32f, .32f);
        float lookY = Math.clamp((my-cy+height*.28f)*.002f, -.16f, .2f);
        model.head.yaw = -lookX;
        model.head.pitch = lookY + .016f*breath;
        model.body.pitch = .012f*breath;
        model.leftArm.pitch = model.rightLeg.pitch = stride * .39f;
        model.rightArm.pitch = model.leftLeg.pitch = -stride * .39f;
        model.leftArm.roll = -.055f - .015f*breath;
        model.rightArm.roll = -model.leftArm.roll;
        if (model.cape != null) {
            ModelPart cape = model.cloak.body.getChild("cape");
            cape.pitch = -.18f - .035f * stride;
        }
        left = cx-width/2;
        right = left + width;
        top = cy-height/2;
        bottom = top + height;
        float scale = height * .93f/2.125f;
        ctx.addPlayerSkin(model, textures.body().texturePath(), scale, -4, (float)angle,
            -1.0625f + .018f * stride * stride, left, top, right, bottom);
    }
}
