import javax.tools.ToolProvider;
import java.nio.file.*;
import java.util.jar.*;

// Run from client/. The archive contains only Nebula classes and metadata.
class Build {
    public static void main(String[] args) throws Exception {
        Path out = Path.of(args[0]);
        Path classes = Files.createTempDirectory(out, "nebula-classes-");
        var compiler = ToolProvider.getSystemJavaCompiler();
        if (compiler == null || compiler.run(null, null, null, "-encoding", "UTF-8", "--release", "17",
                "-g:none", "-d", classes.toString(), "LiveModule.java", "Switchboard.java",
                "NebulaClient.java", "Overlay.java") != 0) {
            throw new IllegalStateException("Nebula Client requires JDK 17+ at build time");
        }
        try (var jar = new JarOutputStream(Files.newOutputStream(out.resolve("nebula-client.jar")));
             var entries = Files.walk(classes)) {
            add(jar, "fabric.mod.json", Path.of("fabric.mod.json"));
            for (Path file : entries.filter(Files::isRegularFile).sorted().toList())
                add(jar, classes.relativize(file).toString().replace('\\', '/'), file);
        }
    }
    private static void add(JarOutputStream jar, String name, Path file) throws Exception {
        var entry = new JarEntry(name);
        entry.setTime(0L);
        jar.putNextEntry(entry);
        Files.copy(file, jar);
        jar.closeEntry();
    }
}
