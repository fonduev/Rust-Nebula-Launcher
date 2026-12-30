package studio.nebula.v1.mixin;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.ingame.*;
import net.minecraft.client.gui.widget.ClickableWidget;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import studio.nebula.v1.NebulaClient;
import studio.nebula.v1.ui.NebulaFont;
import studio.nebula.v1.ui.Obsidian;

@Mixin(HandledScreen.class)
abstract class InventoryMixin {
    @Shadow protected int x;
    @Shadow protected int y;
    @Shadow protected int backgroundWidth;
    @Shadow protected int backgroundHeight;

    // Native renderMain has already popped its container translation. Both
    // HandledScreen and RecipeBookScreen draw cursors and tooltips afterwards.
    @Inject(method="renderMain", at=@At("TAIL"))
    private void nebula$mark(DrawContext g, int mx, int my, float delta, CallbackInfo ci) {
        if (!NebulaClient.CONFIG.inventoryEmblem) return;
        var screen = (HandledScreen<?>)(Object)this;
        int left = 13, size = 15, top = screen.height-13-size;
        int right = left+size+6+NebulaFont.width(Obsidian.NAME);
        int extra = screen instanceof CreativeInventoryScreen ? 30 : 0;
        if (right+6 > screen.width/2 || top <= 0) return;
        if (right+5 >= x && left < x+backgroundWidth && top < y+backgroundHeight+extra+5) return;
        // Protect the book and its tabs, including the left-hand narrow layout.
        if (screen instanceof RecipeBookScreen<?> && top < screen.height/2+91 && right >= x-182) return;
        for (var child : screen.children()) {
            if (child instanceof ClickableWidget w && w.visible && w.getX() < right+3
                && w.getRight() > left-3 && w.getY() < top+size+3 && w.getBottom() > top-3) return;
        }
        Obsidian.brand(g, left, top, size, 0xB3FAFAFA);
    }
}
