package studio.nebula.v1.ui;

import net.minecraft.client.gui.Click;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.multiplayer.MultiplayerScreen;
import net.minecraft.client.gui.screen.multiplayer.MultiplayerWarningScreen;
import net.minecraft.client.gui.screen.option.OptionsScreen;
import net.minecraft.client.gui.screen.pack.PackScreen;
import net.minecraft.client.gui.screen.world.SelectWorldScreen;
import net.minecraft.client.realms.gui.screen.RealmsMainScreen;
import net.minecraft.text.Text;
import net.minecraft.util.Util;
import static studio.nebula.v1.NebulaClient.CONFIG;
import static studio.nebula.v1.ui.Control.Kind.*;
import static studio.nebula.v1.ui.Obsidian.*;

public final class NebulaTitleScreen extends Screen {
    private PlayerPreview preview;
    private int margin, column, row;
    private long appeared;

    public NebulaTitleScreen() { super(NAME); }

    @Override protected void init() {
        margin = width < 380 ? 20 : 22;
        column = Math.clamp((width - 2*margin)*29/100, 76, 174);
        row = Math.clamp((height - 94) / 5, 18, 30);
        int gap = Math.clamp(row/4, 4, 8);
        int y = Math.max(margin+29, (height - 3*row - 2*gap)/2);
        int right = width - margin - column;
        addDrawableChild(new Control(margin, y, column, row, Text.translatable("menu.singleplayer"), NORMAL,
            () -> client.setScreen(new SelectWorldScreen(this))));
        addDrawableChild(new Control(margin, y+row+gap, column, row, Text.translatable("menu.multiplayer"), PRIMARY,
            () -> client.setScreen(client.options.skipMultiplayerWarning
                ? new MultiplayerScreen(this) : new MultiplayerWarningScreen(this)))).active = client.isMultiplayerEnabled();
        addDrawableChild(new Control(margin, y+2*(row+gap), column, row, Text.literal("Realms"), NORMAL,
            () -> client.setScreen(new RealmsMainScreen(this)))).active = client.isRealmsEnabled();
        addDrawableChild(new Control(margin, height-margin-row, column, row, Text.translatable("menu.quit"), EXIT,
            client::scheduleStop));
        addDrawableChild(new Control(right, y, column, row, Text.translatable("menu.options"), NORMAL,
            () -> client.setScreen(new OptionsScreen(this, client.options))));
        addDrawableChild(new Control(right, y+row+gap, column, row, label("packs"), NORMAL, this::packs));
        addDrawableChild(new Control(right, y+2*(row+gap), column, row, label("settings"), NORMAL,
            () -> client.setScreen(new NebulaConfigScreen(this))));
        preview = new PlayerPreview(client);
        appeared = Util.getMeasuringTimeMs();
    }

    private void packs() {
        client.setScreen(new PackScreen(client.getResourcePackManager(), manager -> {
            client.options.refreshResourcePacks(manager);
            client.setScreen(this);
        }, client.getResourcePackDir(), Text.translatable("resourcePack.title")));
    }

    @Override public boolean shouldCloseOnEsc() { return false; }
    @Override protected boolean allowRotatingPanorama() { return true; }

    @Override public void renderBackground(DrawContext g, int mx, int my, float delta) {
        renderPanoramaBackground(g, delta);
        g.fill(0, 0, width, height, alpha(BASE, CONFIG.backgroundDimOpacity));
        g.fillGradient(0, 0, width, height/4, 0x7009090B, 0x0009090B);
        g.fillGradient(0, height*2/3, width, height, 0x0009090B, 0xAA09090B);
        int edge = width / 5;
        for (int i=0; i<24; i++) {
            int ink = alpha(BASE, .33f*(1-i/24f)*(1-i/24f));
            int a=i*edge/24, b=(i+1)*edge/24;
            g.fill(a,0,b,height,ink);
            g.fill(width-b,0,width-a,height,ink);
        }
    }

    @Override public void render(DrawContext g, int mx, int my, float delta) {
        float elapsed = Math.clamp((Util.getMeasuringTimeMs()-appeared)/680f, 0f, 1f);
        float settle = CONFIG.splashZoomEnabled ? 1f - .02f*(float)Math.pow(1-elapsed, 3) : 1f;
        int area = width - 2*(margin+column+6);
        int size = (int)(Math.min(height*.68, Math.min(330, area*1.48))*settle);
        int cy = height/2 - 4;
        if (preview != null && size > 48) {
            preview.draw(g, mx, my, width/2, cy, area, size);
            Text player = Text.literal(client.getSession().getUsername());
            NebulaFont.center(g, player, width/2, cy + size/2+3, DIM);
        }
        var m = g.getMatrices();
        m.pushMatrix();
        m.translate(width*(1-settle)/2, height*(1-settle)/2);
        m.scale(settle, settle);
        super.render(g, mx, my, delta);
        m.popMatrix();
        brand(g, margin, margin, 19, WHITE);
        Text version = Text.literal("Minecraft 1.21.11");
        Text info = label("notice");
        NebulaFont.draw(g, version, width-margin-NebulaFont.width(version), height-margin-21, DIM);
        NebulaFont.draw(g, info, width-margin-NebulaFont.width(info), height-margin-9, MUTED);
    }

    @Override public boolean mouseClicked(Click click, boolean twice) {
        return (click.button() == 0 && preview != null && preview.begin(click.x(), click.y()))
            || super.mouseClicked(click, twice);
    }

    @Override public boolean mouseDragged(Click click, double dx, double dy) {
        return (preview != null && preview.drag(dx)) || super.mouseDragged(click, dx, dy);
    }

    @Override public boolean mouseReleased(Click click) {
        if (preview != null) preview.release();
        return super.mouseReleased(click);
    }
}
