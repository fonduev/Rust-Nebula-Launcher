package studio.nebula.client;

/** Fabric client entrypoint "nebula_live". Implementations must be reversible and idempotent. */
public interface LiveModule {
    String id();
    String title();
    boolean enabled();
    /** Invoked on Minecraft's client thread. Leave the old state intact on failure. */
    void setEnabled(boolean enabled);
}
