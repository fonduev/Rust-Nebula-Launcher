import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface SandboxInstance {
  folderName: string;
  name: string;
  mcVersion: string;
  loader: string;
  loaderVersion: string;
  isVanilla: boolean;
  playtimeMinutes: number;
  bannerWallpaper: string;
}

export interface LocalVersionSummary {
  id: string;
  versionType: string;
  releaseTime: string;
  mainClass: string;
  javaMajorVersion: number;
  isVanilla: boolean;
  clientJarExists: boolean;
  inheritsFrom?: string | null;
}

export interface RemoteVersionSummary {
  id: string;
  versionType: string;
  url: string;
  releaseTime: string;
  sha1: string;
  installedLocally: boolean;
}

export interface VersionManifestOverview {
  latestRelease: string;
  latestSnapshot: string;
  source: "remote" | "cache" | string;
  versions: RemoteVersionSummary[];
}

export interface JavaRuntime {
  path: string;
  consolePath: string;
  majorVersion: number;
  versionString: string;
  vendor: string;
  arch: string;
  source: string;
}

export interface JavaCompatibilityReport {
  requiredMajor: number;
  compatible: boolean;
  selected?: JavaRuntime | null;
  message: string;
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
  localVersions: LocalVersionSummary[];
  detectedJavas: JavaRuntime[];
}

export type LaunchAccountPayload = {
  mode: "offline";
  username: string;
};

export interface LaunchVanillaRequest {
  versionId: string;
  instanceFolder?: string | null;
  account: LaunchAccountPayload;
  ramMb: number;
  customJavaPath?: string | null;
  width?: number | null;
  height?: number | null;
}

export interface LaunchStartedResponse {
  runId: string;
  pid: number;
  versionId: string;
  instanceFolder: string;
  gameDir: string;
  javaPath: string;
  downloadedCount: number;
  cachedCount: number;
}

export interface LaunchProgressEvent {
  runId: string;
  versionId: string;
  stage: "manifest" | "client" | "libraries" | "natives" | "assets" | "ready" | string;
  message: string;
  completed: number;
  total: number;
  bytesDownloaded: number;
  totalBytes: number;
  percent: number;
}

export interface GameLogEvent {
  runId: string;
  versionId: string;
  stream: "stdout" | "stderr" | "system" | string;
  line: string;
  timestampMs: number;
}

export interface GameStateEvent {
  runId: string;
  versionId: string;
  status: "preparing" | "running" | "stopped" | "exited" | "error" | string;
  exitCode?: number | null;
  message: string;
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
  localVersions: [],
  detectedJavas: [],
};

export async function getAppBootstrap(): Promise<AppBootstrap> {
  if (!isTauriRuntime()) {
    return FALLBACK_BOOTSTRAP;
  }
  return invoke<AppBootstrap>("get_app_bootstrap");
}

export async function fetchVanillaVersions(
  forceRefresh = false
): Promise<VersionManifestOverview> {
  if (!isTauriRuntime()) {
    return { latestRelease: "1.21.1", latestSnapshot: "", source: "fallback", versions: [] };
  }
  return invoke<VersionManifestOverview>("fetch_vanilla_versions", { forceRefresh });
}

export async function detectJavas(): Promise<JavaRuntime[]> {
  if (!isTauriRuntime()) return [];
  return invoke<JavaRuntime[]>("detect_javas");
}

export async function checkVersionJava(requiredMajor: number): Promise<JavaCompatibilityReport> {
  if (!isTauriRuntime()) {
    return {
      requiredMajor,
      compatible: false,
      message: "Ejecuta dentro de Tauri para detectar Java.",
    };
  }
  return invoke<JavaCompatibilityReport>("check_version_java", { requiredMajor });
}

export async function createVanillaInstance(
  versionId: string,
  name?: string | null
): Promise<SandboxInstance> {
  return invoke<SandboxInstance>("create_vanilla_instance", {
    versionId,
    name: name ?? null,
  });
}

export async function launchVanilla(req: LaunchVanillaRequest): Promise<LaunchStartedResponse> {
  return invoke<LaunchStartedResponse>("launch_vanilla", { req });
}

export async function stopGame(runId?: string | null): Promise<number> {
  return invoke<number>("stop_game", { runId: runId ?? null });
}

export async function listenLaunchProgress(
  handler: (payload: LaunchProgressEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<LaunchProgressEvent>("launch-progress", (ev) => handler(ev.payload));
}

export async function listenGameLog(
  handler: (payload: GameLogEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<GameLogEvent>("game-log", (ev) => handler(ev.payload));
}

export async function listenGameState(
  handler: (payload: GameStateEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<GameStateEvent>("game-state", (ev) => handler(ev.payload));
}
