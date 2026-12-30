package studio.nebula.v1.ui;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.text.StyleSpriteSource;
import net.minecraft.text.Text;
import net.minecraft.util.Identifier;
import static studio.nebula.v1.NebulaClient.CONFIG;

public final class NebulaFont {
    private static final StyleSpriteSource MODERN =
        new StyleSpriteSource.Font(Identifier.of("nebula_client", "nebula"));

    private NebulaFont() {}

    public static Text style(Text label) {
        return label.copy().styled(s -> s.withFont("minecraft".equals(CONFIG.fontMode)
            ? StyleSpriteSource.DEFAULT : MODERN));
    }

    public static int width(Text label) {
        return MinecraftClient.getInstance().textRenderer.getWidth(style(label));
    }

    public static void draw(DrawContext ctx, Text label, int x, int y, int color) {
        ctx.drawText(MinecraftClient.getInstance().textRenderer, style(label), x, y, color, false);
    }

    public static void center(DrawContext ctx, Text text, int middle, int y, int color) {
        draw(ctx, text, middle - width(text) / 2, y, color);
    }
}
