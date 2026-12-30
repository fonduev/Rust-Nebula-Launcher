package studio.nebula.v1.module;

import net.minecraft.text.Text;

public interface NebulaModule {
    String id();
    Text name();
    ModuleCategory category();
    boolean enabled();
    void setEnabled(boolean enabled);
}
