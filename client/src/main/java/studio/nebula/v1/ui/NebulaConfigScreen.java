package studio.nebula.v1.ui;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.client.input.KeyInput;
import net.minecraft.text.Text;
import org.lwjgl.glfw.GLFW;
import java.util.ArrayList;
import java.util.List;
import static studio.nebula.v1.NebulaClient.*;
import static studio.nebula.v1.ui.Control.Kind.*;
import static studio.nebula.v1.ui.Obsidian.*;

public final class NebulaConfigScreen extends Screen {
    private final Screen parent;
    private final List<Row> rows = new ArrayList<>();
    private record Row(ClickableWidget widget, int offset) {}
    private boolean modules;
    private int left, top, w, h, side, x, y, content, end, max;
    private float scroll, target;
    private long previous;

    public NebulaConfigScreen(Screen parent) {
        super(NAME);
        this.parent = parent;
    }

    @Override protected void init() {
        rows.clear();
        w = Math.min(484, width-20);
        h = Math.min(246, height-20);
        left = (width-w)/2;
        top = (height-h)/2;
        side = Math.clamp(w/3, 90, 132);
        x = left+side+12;
        y = top+36;
        end = top+h-10;
        content = w-side-24;
        int tab = side-16;
        addDrawableChild(new Control(left+8,y,tab,22,label("appearance"),TAB,()->!modules,()->page(false)));
        addDrawableChild(new Control(left+8,y+26,tab,22,label("modules"),TAB,()->modules,()->page(true)));
        addDrawableChild(new Control(left+8,top+h-30,tab,22,Text.translatable("gui.done"),NORMAL,this::close));

        if (!modules) {
            int half = (content-4)/2;
            row(new Control(x,0,half,23,label("modern"),TAB,()->"modern".equals(CONFIG.fontMode),
                ()->font("modern")),16);
            row(new Control(x+half+4,0,half,23,label("minecraft"),TAB,()->"minecraft".equals(CONFIG.fontMode),
                ()->font("minecraft")),16);
            row(new Control(x,0,content,24,label("zoom"),TOGGLE,()->CONFIG.splashZoomEnabled,()->{
                CONFIG.splashZoomEnabled = !CONFIG.splashZoomEnabled;
                CONFIG.save();
            }),49);
            row(new Control(x,0,content,24,label("emblem"),TOGGLE,()->CONFIG.inventoryEmblem,()->{
                CONFIG.inventoryEmblem = !CONFIG.inventoryEmblem;
                CONFIG.save();
            }),78);
            row(new DimSlider(x,0,content),115);
        } else {
            for (var mod : MODULES.all()) {
                row(new Control(x,0,content,24,mod.name(),TOGGLE,mod::enabled,
                    ()->MODULES.setEnabled(mod.id(), !mod.enabled())),rows.size()*29);
            }
        }
        max = rows.stream().mapToInt(r->r.offset()+r.widget().getHeight()).max().orElse(0);
        max = Math.max(0, max-(end-y));
        scroll = target = 0;
        layout();
    }

    private void font(String mode) {
        CONFIG.fontMode = mode;
        CONFIG.save();
    }

    private void page(boolean next) {
        if (modules == next) return;
        modules = next;
        setFocused(null);
        clearChildren();
        init();
    }

    private void row(ClickableWidget widget, int offset) {
        rows.add(new Row(addDrawableChild(widget), offset));
    }

    private void layout() {
        for (Row r : rows) {
            var item = r.widget();
            item.setY(y+r.offset()-Math.round(scroll));
            item.visible = item.getY()+item.getHeight() > y && item.getY()<end;
            item.active = item.getY() >= y && item.getY()+item.getHeight() <= end;
        }
    }

    @Override public boolean mouseScrolled(double mx, double my, double dx, double dy) {
        if (max == 0 || mx<x || mx>x+content || my<y || my>end) return false;
        target = Math.clamp(target - (float)dy*25,0f,(float)max);
        return true;
    }

    @Override public boolean keyPressed(KeyInput key) {
        if (key.key() == GLFW.GLFW_KEY_RIGHT_SHIFT) { close(); return true; }
        return super.keyPressed(key);
    }

    @Override public void close() { CONFIG.save(); client.setScreen(parent); }
    @Override public boolean shouldPause() { return false; }

    @Override public void renderBackground(DrawContext g, int mx, int my, float delta) {
        if (parent != null) parent.renderBackground(g, mx, my, delta);
        g.fill(0,0,width,height,0x9909090B);
    }

    @Override public void render(DrawContext g, int mx, int my, float delta) {
        long now = System.nanoTime();
        float fraction = 1 - (float)Math.exp(-Math.min(.15, (now-previous)*1e-9)*18);
        previous = now;
        scroll += (target-scroll)*fraction;
        layout();
        panel(g,left,top,w,h);
        g.fill(left+side,top+1,left+side+1,top+h-1,BORDER);
        brand(g,left+10,top+10,15,WHITE);
        NebulaFont.draw(g,label(modules ? "modules" : "appearance"),x,top+13,WHITE);
        for (var child : children()) {
            if (child instanceof ClickableWidget widget && widget.getX() < x)
                widget.render(g,mx,my,delta);
        }
        g.enableScissor(x-1, y, x+content+1, end);
        try {
            if (!modules) NebulaFont.draw(g,label("font"),x,y+2-Math.round(scroll),DIM);
            if (modules && rows.isEmpty()) {
                int center = (y+end)/2;
                NebulaFont.center(g,label("empty"),x+content/2,center-10,WHITE);
                NebulaFont.center(g,label("later"),x+content/2,center+6,DIM);
            }
            for (Row r : rows) r.widget().render(g,mx,my,delta);
        } finally { g.disableScissor(); }
        if (max > 0) {
            int marker = y+Math.round(scroll/max*(end-y-20));
            g.fill(x+content+5,marker,x+content+7,marker+20,MUTED);
        }
    }
}
