package studio.nebula.v1.ui;

import java.io.IOException;
import net.minecraft.client.gl.RenderPipelines;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.texture.*;
import net.minecraft.util.Identifier;
import org.slf4j.LoggerFactory;
import static studio.nebula.v1.ui.Obsidian.*;

public final class Loading {
    private static final Identifier ART = Identifier.of("nebula_client", "boot_emblem");
    private static boolean registered;
    private long previous;
    private float progress;

    public static void init(TextureManager textures) {
        // This texture is needed before the atlas and font providers have loaded.
        try (var stream = Loading.class.getResourceAsStream("/assets/nebula_client/textures/gui/emblem.png")) {
            if (stream == null) throw new IOException("Missing Nebula emblem");
            textures.registerTexture(ART, new NativeImageBackedTexture(() -> "Nebula", NativeImage.read(stream)));
            registered = true;
        } catch (IOException | RuntimeException e) {
            registered = false;
            LoggerFactory.getLogger("Nebula").warn("Using default splash", e);
        }
    }

    public static boolean ready() { return registered; }

    public void draw(DrawContext g, long now, float actual, long elapsed, long duration, boolean zoom) {
        float amount = previous == 0 ? 0 : (float)(1 - Math.exp(-(now-previous)/95d));
        previous = now;
        float target = Math.clamp(actual, 0f, 1f);
        progress = elapsed >= 0 ? 1 : Math.max(progress, progress + (target-progress)*amount);
        float t = elapsed < 0 ? 0 : Math.clamp((float)elapsed/duration, 0f, 1f);
        float opacity = 1 - t*t*(3-2*t);
        float scale = zoom ? 1 + 2.5f*(1-(float)Math.pow(2, -8*t)) : 1;
        int w = g.getScaledWindowWidth(), h = g.getScaledWindowHeight();
        int base = Math.clamp(Math.min(w,h)/4, 48, 106);
        int size = Math.round(base*scale), cx=w/2, cy=h/2-7;
        int x=cx-size/2, y=cy-size/2;
        g.createNewRootLayer();
        g.fill(0,0,w,h,alpha(BASE,opacity));
        mark(g,x,y,size,alpha(BORDER,opacity));
        int fill = Math.round(size * progress);
        if (fill>0) {
            g.enableScissor(x,y+size-fill,x+size,y+size);
            try { mark(g,x,y,size,alpha(WHITE,opacity)); }
            finally { g.disableScissor(); }
        }
        if (t < .22f) percent(g, elapsed < 0 ? Math.min(99,(int)(100*progress)) : 100,
            cx, cy+base/2+13, alpha(DIM,1-t/.22f));
    }

    private static void mark(DrawContext g, int x, int y, int size, int tint) {
        g.drawTexture(RenderPipelines.GUI_TEXTURED, ART, x,y,0,0,size,size,size,size,tint);
    }

    // A tiny boot-only numeral set keeps the percentage legible before the first font reload.
    private static final String[] DIGITS = {
        "75557","26227","71747","71717","55711","74717","74757","71111","75757","75717","51245"
    };
    private static void percent(DrawContext g, int value, int center, int top, int tint) {
        String label = value + "%";
        int x = center - label.length()*2;
        for (int i=0; i<label.length(); i++,x+=4) {
            int index = label.charAt(i)=='%' ? 10 : label.charAt(i)-'0';
            for (int row=0; row<5; row++) {
                int bits = DIGITS[index].charAt(row)-'0';
                for (int col=0; col<3; col++) if ((bits & (4>>col))!=0)
                    g.fill(x+col,top+row,x+col+1,top+row+1,tint);
            }
        }
    }
}
