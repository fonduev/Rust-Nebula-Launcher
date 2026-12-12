import { invoke } from "@tauri-apps/api/core";

export interface SandboxInstance {
  folderName: string;
  name: string;
  mcVersion: string;
  loader: string;
  loaderVersion: string;
  playtimeMinutes: number;
  bannerWallpaper: string;
}

export interface AppBootstrap {
  appVersion: string;
  buildMode: "development" | "release" | string;
  activeTheme: "galaxy" | string;
  offlineDevUnlocked: boolean;
  sandboxMcDir: string;
  sandboxExists: boolean;
  galaxyWallpapers: string[];
  instances: SandboxInstance[];
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const FALLBACK_BOOTSTRAP: AppBootstrap = {
  appVersion: "0.1.0",
  buildMode: "development",
  activeTheme: "galaxy",
  offlineDevUnlocked: true,
  sandboxMcDir: "C:/Users/renee/Documents/Web/Nebula-Minecraft-Sandbox",
  sandboxExists: false,
  galaxyWallpapers: ["nebula.jpg", "galaxy.jpg", "cosmos.jpg", "starry_night.jpg"],
  instances: [],
};

export async function getAppBootstrap(): Promise<AppBootstrap> {
  if (!isTauriRuntime()) {
    return FALLBACK_BOOTSTRAP;
  }
  return invoke<AppBootstrap>("get_app_bootstrap");
}
