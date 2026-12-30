package studio.nebula.v1;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonParseException;
import net.fabricmc.loader.api.FabricLoader;
import org.slf4j.LoggerFactory;
import java.io.IOException;
import java.nio.file.*;
import java.util.LinkedHashMap;
import java.util.Map;

public final class NebulaConfig {
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();
    private static Path file() {
        return FabricLoader.getInstance().getConfigDir().resolve("nebula-client.json");
    }

    public String fontMode = "modern";
    public boolean splashZoomEnabled = true;
    public boolean inventoryEmblem = true;
    public float backgroundDimOpacity = .70f;
    public Map<String, Boolean> modules = new LinkedHashMap<>();

    public static NebulaConfig load() {
        Path path = file();
        if (Files.isRegularFile(path)) {
            try (var reader = Files.newBufferedReader(path)) {
                var cfg = GSON.fromJson(reader, NebulaConfig.class);
                if (cfg != null) {
                    if (!"minecraft".equals(cfg.fontMode)) cfg.fontMode = "modern";
                    cfg.backgroundDimOpacity = Float.isFinite(cfg.backgroundDimOpacity)
                        ? Math.clamp(cfg.backgroundDimOpacity, .5f, .9f) : .70f;
                    if (cfg.modules == null) cfg.modules = new LinkedHashMap<>();
                    cfg.modules.values().removeIf(java.util.Objects::isNull);
                    return cfg;
                }
            } catch (IOException | JsonParseException e) {
                LoggerFactory.getLogger("Nebula").warn("Cannot read preferences", e);
            }
        }
        return new NebulaConfig();
    }

    public void save() {
        Path target = file();
        try {
            Files.createDirectories(target.getParent());
            Path tmp = Files.createTempFile(target.getParent(), ".nebula-", ".tmp");
            try {
                Files.writeString(tmp, GSON.toJson(this));
                try {
                    Files.move(tmp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                } catch (AtomicMoveNotSupportedException e) {
                    Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING);
                }
            } finally {
                Files.deleteIfExists(tmp);
            }
        } catch (IOException e) {
            LoggerFactory.getLogger("Nebula").warn("Could not save preferences", e);
        }
    }
}
