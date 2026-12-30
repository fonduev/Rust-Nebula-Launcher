package studio.nebula.client;

import java.lang.reflect.*;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.List;

/** Fabric's HUD event. Resolve the two production naming schemes once at startup. */
final class Overlay {
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm");
    private final Object game;
    private final Field font, player;
    private final Method fps, x, y, z, text, fill, width;
    private final Class<?> idType, hudElement;
    private final Object id;
    private final Feature frames = new Feature("nebula.fps", "FPS", true);
    private final Feature position = new Feature("nebula.xyz", "Coordenadas", false);
    private final Feature time = new Feature("nebula.clock", "Reloj local", false);
    private boolean failed;

    private static final class Feature implements LiveModule {
        final String id, title;
        boolean enabled;
        Feature(String id, String title, boolean enabled) {
            this.id = id;
            this.title = title;
            this.enabled = enabled;
        }
        public String id() { return id; }
        public String title() { return title; }
        public boolean enabled() { return enabled; }
        public void setEnabled(boolean enabled) { this.enabled = enabled; }
    }

    List<LiveModule> modules() { return List.of(frames, position, time); }

    Overlay(Class<?> mc, Object game, boolean mapped) throws ReflectiveOperationException {
        this.game = game;
        hudElement = Class.forName("net.fabricmc.fabric.api.client.rendering.v1.hud.HudElement");
        idType = Class.forName(mapped ? "net.minecraft.class_2960" : "net.minecraft.resources.Identifier");
        id = idType.getMethod(mapped ? "method_60655" : "fromNamespaceAndPath", String.class, String.class)
                .invoke(null, "nebula_client", "status");
        var draw = java.util.Arrays.stream(hudElement.getMethods())
                .filter(m -> Modifier.isAbstract(m.getModifiers()) && m.getParameterCount() == 2)
                .findFirst().orElseThrow().getParameterTypes()[0];
        font = mc.getField(mapped ? "field_1772" : "font");
        player = mc.getField(mapped ? "field_1724" : "player");
        fps = mc.getMethod(mapped ? "method_47599" : "getFps");
        x = player.getType().getMethod(mapped ? "method_31477" : "getBlockX");
        y = player.getType().getMethod(mapped ? "method_31478" : "getBlockY");
        z = player.getType().getMethod(mapped ? "method_31479" : "getBlockZ");
        width = font.getType().getMethod(mapped ? "method_1727" : "width", String.class);
        fill = draw.getMethod(mapped ? "method_25294" : "fill", int.class, int.class, int.class, int.class, int.class);
        Class<?>[] signature = {font.getType(), String.class, int.class, int.class, int.class, boolean.class};
        Method label;
        try {
            label = draw.getMethod(mapped ? "method_51433" : "text", signature);
        } catch (NoSuchMethodException e) {
            label = draw.getMethod("drawString", signature);
        }
        text = label;
    }

    void register() throws ReflectiveOperationException {
        Class<?> registry = Class.forName("net.fabricmc.fabric.api.client.rendering.v1.hud.HudElementRegistry");
        Object chat = Class.forName("net.fabricmc.fabric.api.client.rendering.v1.hud.VanillaHudElements")
                .getField("CHAT").get(null);
        Object element = Proxy.newProxyInstance(hudElement.getClassLoader(), new Class<?>[]{hudElement},
                (self, method, args) -> {
                    if (method.getName().equals("hashCode")) return System.identityHashCode(self);
                    if (method.getName().equals("equals")) return self == args[0];
                    if (method.getName().equals("toString")) return "NebulaClientHUD";
                    if (!failed && args != null && args.length == 2) {
                        try { render(args[0]); }
                        catch (ReflectiveOperationException | RuntimeException error) {
                            failed = true;
                            System.err.println("[Nebula] HUD disabled: " + error);
                        }
                    }
                    return null;
                });
        registry.getMethod("attachElementBefore", idType, idType, hudElement).invoke(null, chat, id, element);
    }

    private void render(Object graphics) throws ReflectiveOperationException {
        Object local = player.get(game);
        if (local == null) return;
        int top = 8;
        if (frames.enabled) top = row(graphics, top, fps.invoke(game) + " FPS");
        if (position.enabled) top = row(graphics, top,
                "X " + x.invoke(local) + "   Y " + y.invoke(local) + "   Z " + z.invoke(local));
        if (time.enabled) row(graphics, top, LocalTime.now().format(CLOCK));
    }

    private int row(Object graphics, int top, String label) throws ReflectiveOperationException {
        Object face = font.get(game);
        int right = 20 + (int) width.invoke(face, label);
        fill.invoke(graphics, 8, top, right, top + 17, 0xD909090B);
        fill.invoke(graphics, 8, top + 3, 9, top + 14, 0xFFA1A1AA);
        text.invoke(graphics, face, label, 14, top + 5, 0xFFFAFAFA, false);
        return top + 20;
    }
}
