package studio.nebula.v1.ui;

import net.minecraft.client.gui.Click;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.narration.NarrationMessageBuilder;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.client.input.KeyInput;
import net.minecraft.text.Text;
import org.lwjgl.glfw.GLFW;
import static studio.nebula.v1.NebulaClient.CONFIG;
import static studio.nebula.v1.ui.Obsidian.*;

final class DimSlider extends ClickableWidget {
    DimSlider(int x, int y, int w) { super(x, y, w, 30, label("dim")); }

    private void change(double mouseX) {
        double ratio = (mouseX-getX()-3) / (width-6);
        CONFIG.backgroundDimOpacity = Math.clamp(50 + Math.round(40*ratio), 50, 90)/100f;
    }

    @Override public void onClick(Click click, boolean twice) { change(click.x()); }
    @Override protected void onDrag(Click click, double dx, double dy) { change(click.x()); }
    @Override public void onRelease(Click click) { CONFIG.save(); }

    @Override public boolean keyPressed(KeyInput key) {
        if (key.key() != GLFW.GLFW_KEY_LEFT && key.key() != GLFW.GLFW_KEY_RIGHT) return false;
        CONFIG.backgroundDimOpacity = Math.clamp(CONFIG.backgroundDimOpacity
            + (key.key() == GLFW.GLFW_KEY_LEFT ? -.01f : .01f), .50f, .90f);
        CONFIG.save();
        return true;
    }

    @Override protected void appendClickableNarrations(NarrationMessageBuilder builder) { appendDefaultNarrations(builder); }

    @Override protected void renderWidget(DrawContext g, int mx, int my, float tick) {
        int x=getX(), y=getY();
        int thumb = x+3 + Math.round((width-6)*(CONFIG.backgroundDimOpacity-.50f)/.40f);
        Text value = Text.literal(Math.round(100*CONFIG.backgroundDimOpacity)+"%");
        NebulaFont.draw(g, getMessage(), x, y+2, DIM);
        NebulaFont.draw(g, value, x+width-NebulaFont.width(value), y+2, WHITE);
        g.fill(x, y+21, x+width, y+23, RAISED);
        g.fill(x, y+21, thumb, y+23, isSelected() ? WHITE : DIM);
        g.fill(thumb-3, y+17, thumb+3, y+27, WHITE);
    }
}
