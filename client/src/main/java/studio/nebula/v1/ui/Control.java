package studio.nebula.v1.ui;

import java.util.function.BooleanSupplier;
import net.minecraft.client.gui.Click;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.narration.NarrationMessageBuilder;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.client.input.KeyInput;
import net.minecraft.text.Text;
import org.lwjgl.glfw.GLFW;
import static studio.nebula.v1.ui.Obsidian.*;

public class Control extends ClickableWidget {
    public enum Kind { NORMAL, PRIMARY, EXIT, TAB, TOGGLE }
    private final Kind kind;
    private final BooleanSupplier selected;
    private final Runnable action;
    private float hover;
    private long last;

    public Control(int x, int y, int w, int h, Text text, Kind kind, BooleanSupplier selected, Runnable action) {
        super(x, y, w, h, text);
        this.kind = kind;
        this.action = action;
        this.selected = selected;
    }

    public Control(int x, int y, int w, int h, Text text, Kind kind, Runnable action) {
        this(x, y, w, h, text, kind, () -> false, action);
    }

    @Override public void onClick(Click click, boolean doubleClick) { action.run(); }

    @Override public boolean keyPressed(KeyInput input) {
        if (active && visible && (input.key() == GLFW.GLFW_KEY_ENTER || input.key() == GLFW.GLFW_KEY_SPACE
            || input.key() == GLFW.GLFW_KEY_KP_ENTER)) {
            action.run();
            return true;
        }
        return super.keyPressed(input);
    }

    @Override protected void appendClickableNarrations(NarrationMessageBuilder builder) {
        appendDefaultNarrations(builder);
    }

    @Override protected void renderWidget(DrawContext g, int mx, int my, float delta) {
        long now = System.nanoTime();
        float step = last == 0 ? 0 : Math.min(1f, (now-last)/150_000_000f);
        last = now;
        hover = Math.clamp(hover + (active && isSelected() ? step : -step), 0f, 1f);
        int x = getX(), y = getY(), w = getWidth(), h = getHeight();
        boolean primary = kind == Kind.PRIMARY && active;
        boolean tab = kind == Kind.TAB;
        boolean toggle = kind == Kind.TOGGLE;
        boolean on = selected.getAsBoolean();
        int bg = primary ? blend(WHITE, 0xFFE4E4E7, hover)
            : blend(tab ? (on ? RAISED : PANEL) : SOFT, RAISED, hover);
        int edge = isFocused() ? DIM : primary ? bg : blend(tab ? bg : BORDER, HOVER, hover);
        int ink = !active ? MUTED : primary ? BASE : kind == Kind.EXIT
            ? blend(DIM, 0xFFFCA5A5, hover) : tab && !on ? DIM : WHITE;
        g.fill(x, y, x+w, y+h, edge);
        g.fill(x+1, y+1, x+w-1, y+h-1, bg);
        int pad = Math.min(10, w/12);
        int available = w - pad*2 - (toggle ? 23 : 0);
        float scale = Math.min(1, (float)available/Math.max(1, NebulaFont.width(getMessage())));
        var pose = g.getMatrices();
        pose.pushMatrix();
        pose.translate(x+pad, y + (h-9*scale)/2);
        pose.scale(scale, scale);
        NebulaFont.draw(g, getMessage(), 0, 0, ink);
        pose.popMatrix();
        if (toggle) {
            int left = x+w-pad-18, top = y+(h-10)/2;
            g.fill(left, top, left+18, top+10, on ? WHITE : HOVER);
            int thumb = left + (on ? 10 : 2);
            g.fill(thumb, top+2, thumb+6, top+8, on ? BASE : DIM);
        }
    }
}
