import { useEffect, useState } from "react";
import { getAppBootstrap, type AppBootstrap } from "./lib/tauri";
import { BackgroundStage } from "./components/layout/BackgroundStage";
import { TopNav, type NavTab } from "./components/layout/TopNav";
import { PhasePlaceholderView } from "./components/layout/PhasePlaceholderView";
import { HomeView } from "./features/home/HomeView";

const INITIAL_BOOTSTRAP: AppBootstrap = {
  appVersion: "0.1.0",
  buildMode: "development",
  activeTheme: "galaxy",
  offlineDevUnlocked: true,
  sandboxMcDir: "C:/Users/renee/Documents/Web/Nebula-Minecraft-Sandbox",
  sandboxExists: false,
  galaxyWallpapers: ["nebula.jpg", "galaxy.jpg", "cosmos.jpg", "starry_night.jpg"],
  instances: [],
};

export function App() {
  const [bootstrap, setBootstrap] = useState<AppBootstrap>(INITIAL_BOOTSTRAP);
  const [activeTab, setActiveTab] = useState<NavTab>("home");
  const [wallpaperIndex, setWallpaperIndex] = useState<number>(0);
  const [selectedInstanceFolder, setSelectedInstanceFolder] = useState<string | null>(null);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    getAppBootstrap()
      .then((data) => {
        if (!mounted) return;
        setBootstrap(data);
        if (data.instances.length > 0) {
          setSelectedInstanceFolder((prev) => prev ?? data.instances[0].folderName);
        }
      })
      .catch((err) => {
        if (!mounted) return;
        setBootstrapError(
          err instanceof Error ? err.message : "No se pudo leer el estado inicial desde Rust."
        );
      });

    return () => {
      mounted = false;
    };
  }, []);

  const wallpapers =
    bootstrap.galaxyWallpapers.length > 0
      ? bootstrap.galaxyWallpapers
      : INITIAL_BOOTSTRAP.galaxyWallpapers;

  const activeWallpaper = wallpapers[wallpaperIndex % wallpapers.length];

  const handleCycleWallpaper = () => {
    setWallpaperIndex((prev) => (prev + 1) % wallpapers.length);
  };

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#050611] text-slate-100">
      <BackgroundStage wallpaper={activeWallpaper} />

      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        activeWallpaper={activeWallpaper}
        onCycleWallpaper={handleCycleWallpaper}
        buildMode={bootstrap.buildMode}
        offlineDevUnlocked={bootstrap.offlineDevUnlocked}
      />

      {bootstrapError && (
        <div className="relative z-20 mx-6 mt-2 rounded-xl border border-amber-400/35 bg-amber-500/15 px-4 py-2 text-xs text-amber-100 backdrop-blur-md">
          Aviso al conectar con Rust IPC: {bootstrapError}
        </div>
      )}

      {activeTab === "home" ? (
        <HomeView
          bootstrap={bootstrap}
          selectedInstanceFolder={selectedInstanceFolder}
          onSelectInstance={setSelectedInstanceFolder}
          onNavigate={setActiveTab}
        />
      ) : (
        <PhasePlaceholderView
          tab={activeTab}
          sandboxDir={bootstrap.sandboxMcDir}
          onBackHome={() => setActiveTab("home")}
        />
      )}
    </div>
  );
}

export default App;
