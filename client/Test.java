package studio.nebula.client;

import java.nio.file.*;
import java.util.*;

public class Test {
    static class ExternalMod implements LiveModule {
        boolean active;
        int changes;
        public String id() {return "example.overlay";}
        public String title() {return "Ejemplo";}
        public boolean enabled() {return active;}
        public void setEnabled(boolean value) {active = value; changes++;}
    }
    public static void main(String[] args) throws Exception {
        Path dir = Files.createTempDirectory("nebula-live-");
        Path config = dir.resolve("settings.tsv");
        Path state = dir.resolve("session.tsv");
        var mod = new ExternalMod();
        var tasks = new ArrayDeque<Runnable>();
        var board = new Switchboard(dir, tasks::add, List.of(mod), "ready");
        Files.writeString(config,"example.overlay\t1\n");
        board.tick();
        board.tick();
        if (mod.active || tasks.size()!=1) throw new AssertionError("Must run on game thread");
        tasks.remove().run();
        board.tick();
        tasks.remove().run();
        if (!mod.active || !Files.readString(state).contains("example.overlay\t1\tEjemplo")) throw new AssertionError("Enable");
        Files.writeString(config,"example.overlay\t0\n");
        board.tick();
        tasks.remove().run();
        board.tick();
        tasks.remove().run();
        if (mod.active || mod.changes!=2 || !Files.readString(state).contains("example.overlay\t0\tEjemplo")) throw new AssertionError("Disable");
        Files.delete(config); Files.delete(state); Files.delete(dir);
        System.out.println("PASS: live enable, acknowledgement, idempotence and live disable on game executor");
    }
}
