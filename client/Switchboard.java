package studio.nebula.client;

import java.io.*;
import java.nio.file.*;
import java.nio.file.attribute.FileTime;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** Only the worker does disk IO. Acknowledgements reflect actual module state. */
final class Switchboard {
    private final Path requests, status;
    private final List<LiveModule> modules;
    private final Executor gameThread;
    private final String hud;
    private final AtomicBoolean dispatched = new AtomicBoolean();
    private volatile String snapshot = "";
    private String published = "";
    private long lastTouch;
    private boolean warned;

    Switchboard(Path dir, Executor gameThread, Collection<LiveModule> modules, String hud) {
        this.requests = dir.resolve("settings.tsv");
        this.status = dir.resolve("session.tsv");
        this.gameThread = gameThread;
        this.hud = hud;
        var byId = new LinkedHashMap<String,LiveModule>();
        for (var module : modules) {
            if (module.id().matches("[a-z0-9_.-]{1,64}") && byId.size() < 64)
                byId.putIfAbsent(module.id(), module);
        }
        this.modules = List.copyOf(byId.values());
    }

    void start() {
        var worker = Executors.newSingleThreadScheduledExecutor(task -> {
            Thread thread = new Thread(task, "Nebula Client settings");
            thread.setDaemon(true);
            return thread;
        });
        worker.scheduleWithFixedDelay(() -> {
            try {
                tick();
                warned = false;
            } catch (Exception e) {
                if (!warned) System.err.println("[Nebula] Could not sync modules: " + e.getClass().getSimpleName());
                warned = true;
            }
        }, 0, 150, TimeUnit.MILLISECONDS);
    }

    void tick() throws IOException {
        if (dispatched.get()) return;
        Map<String, Boolean> desired = new HashMap<>();
        if (Files.isRegularFile(requests) && Files.size(requests) <= 16384) {
            for (String line : Files.readAllLines(requests)) {
                String[] parts = line.split("\t");
                if (parts.length == 2 && ("0".equals(parts[1]) || "1".equals(parts[1])))
                    desired.put(parts[0], parts[1].equals("1"));
            }
        }
        dispatched.set(true);
        gameThread.execute(() -> {
            try {
                var response = new StringBuilder().append(ProcessHandle.current().pid()).append('\t').append(hud).append('\n');
                for (var module : modules) {
                    try {
                        Boolean wanted = desired.get(module.id());
                        if (wanted != null && module.enabled() != wanted) module.setEnabled(wanted);
                        String label = module.title().replaceAll("[\\p{Cntrl}]", " ").strip();
                        if (label.length() > 80 || label.isBlank()) label = module.id();
                        response.append(module.id()).append('\t').append(module.enabled() ? 1 : 0)
                                .append('\t').append(label).append('\n');
                    } catch (RuntimeException | LinkageError e) {
                        // A broken third-party module must not interrupt the game or its peers.
                    }
                }
                snapshot = response.toString();
            } finally {
                dispatched.set(false);
            }
        });
        String current = snapshot;
        if (current.isEmpty()) return;
        long now = System.currentTimeMillis();
        if (!current.equals(published) || !Files.exists(status)) {
            Files.createDirectories(status.getParent());
            Path tmp = Files.createTempFile(status.getParent(), "state-", ".tmp");
            try {
                Files.writeString(tmp, current);
                try {
                    Files.move(tmp, status, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                } catch (AtomicMoveNotSupportedException e) {
                    Files.move(tmp, status, StandardCopyOption.REPLACE_EXISTING);
                }
            } finally {
                Files.deleteIfExists(tmp);
            }
            published = current;
            lastTouch = now;
        } else if (now - lastTouch >= 2000) {
            Files.setLastModifiedTime(status, FileTime.fromMillis(now));
            lastTouch = now;
        }
    }
}
