package studio.nebula.v1.ui;

import net.minecraft.client.gl.RenderPipelines;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.text.Text;
import net.minecraft.util.Identifier;

public final class Obsidian {
    public static final int BASE = 0xFF09090B, PANEL = 0xFF111113, BORDER = 0xFF1F1F23,
        HOVER = 0xFF2E2E34, SOFT = 0xFF18181B, RAISED = 0xFF27272A, WHITE = 0xFFFAFAFA,
        DIM = 0xFFA1A1AA, MUTED = 0xFF71717A;
    public static final Text NAME = Text.literal("Nebula Client");
    private static final Identifier MARK = Identifier.of("nebula_client", "textures/gui/mark.png");

    private Obsidian() {}

    public static int alpha(int color, float opacity) {
        return color & 0xFFFFFF | Math.round(255 * Math.clamp(opacity, 0f, 1f)) << 24;
    }

    public static int blend(int a, int b, float t) {
        int result = 0;
        for (int shift = 0; shift < 32; shift += 8) {
            int start = (a >>> shift) & 255;
            int end = (b >>> shift) & 255;
            result |= Math.round(start + (end - start) * t) << shift;
        }
        return result;
    }

    public static void panel(DrawContext g, int x, int y, int w, int h) {
        g.fill(x, y, x + w, y + h, BORDER);
        g.fill(x+1, y+1, x+w-1, y+h-1, PANEL);
    }

    public static void brand(DrawContext g, int x, int y, int size, int color) {
        g.drawTexture(RenderPipelines.GUI_TEXTURED, MARK, x, y, 0, 0, size, size, size, size, color);
        NebulaFont.draw(g, NAME, x + size + 6, y + (size-9)/2, color);
    }

    public static Text label(String key) { return Text.translatable("nebula." + key); }
}
