import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type SavedAccountType = "microsoft" | "migratedMicrosoftReauth" | "offline";

export interface StoredAccountMeta {
  id: string;
  username: string;
  uuid: string;
  accountType: SavedAccountType;
  ownsMinecraft: boolean;
  needsReauth: boolean;
  skinUrl?: string | null;
  vaultFile?: string | null;
  updatedAtEpochMs: number;
}

export interface AccountsSnapshot {
  activeAccountId?: string | null;
  offlineUnlocked: boolean;
  hasVerifiedMicrosoftOwnership: boolean;
  accounts: StoredAccountMeta[];
}

export interface AuthProgressEvent {
  stage: string;
  message: string;
}

export interface LauncherConfig {
  ramMb: number;
  ramMinMb: number;
  javaPath: string;
  jvmFlags: string[];
  jvmArgsRaw: string;
  language: string;
  multiInstance: boolean;
  gpuCompatMode: boolean;
  discordRpc: boolean;
  closeAction: string;
  closeToTray: boolean;
  autoCloseLauncher: boolean;
  autoUpdate: boolean;
  migratedFromElectronAt?: number | null;
  omittedPlaintextSecretsCount: number;
}

export interface ElectronMigrationStatus {
  electronDir: string;
  electronDetected: boolean;
  hasSettings: boolean;
  hasStats: boolean;
  hasPlaintextAuthTokens: boolean;
  alreadyMigratedAt?: number | null;
  lastAuthUsername?: string | null;
  detectedRamMb?: number | null;
  detectedPlaytimeMinutes?: number | null;
  detectedSessions?: number | null;
}

export interface ElectronMigrationResult {
  migratedSettings: boolean;
  migratedStats: boolean;
  migratedReferenceAccount?: string | null;
  omittedPlaintextSecretsCount: number;
  config: LauncherConfig;
}

export interface DiscordRpcStatus {
  enabled: boolean;
  connected: boolean;
  clientId: string;
  currentDetails: string;
}

export interface LoaderVersionOption {
  version: string;
  stable: boolean;
}

export interface InstallLoaderRequest {
  loader: "fabric" | "quilt";
  mcVersion: string;
  loaderVersion?: string | null;
  instanceName?: string | null;
}

export interface SandboxInstance {
  folderName: string;
  name: string;
  mcVersion: string;
  loader: string;
  loaderVersion: string;
  isVanilla: boolean;
  isSupportedPhase1: boolean;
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
  launcherDataDir: string;
  sandboxExists: boolean;
  galaxyWallpapers: string[];
  instances: SandboxInstance[];
  localVersions: LocalVersionSummary[];
  detectedJavas: JavaRuntime[];
  accounts: AccountsSnapshot;
  config: LauncherConfig;
  electronMigration: ElectronMigrationStatus;
  discordRpc: DiscordRpcStatus;
}

export type LaunchAccountPayload =
  | {
      mode: "offline";
      username: string;
    }
  | {
      mode: "microsoft";
      accountId: string;
    };

export interface LaunchGameRequest {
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
  mcVersion: string;
  loader: string;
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

const DEFAULT_CONFIG: LauncherConfig = {
  ramMb: 4096,
  ramMinMb: 512,
  javaPath: "",
  jvmFlags: [],
  jvmArgsRaw: "",
  language: "es",
  multiInstance: true,
  gpuCompatMode: false,
  discordRpc: true,
  closeAction: "ask",
  closeToTray: false,
  autoCloseLauncher: false,
  autoUpdate: true,
  migratedFromElectronAt: null,
  omittedPlaintextSecretsCount: 0,
};

const FALLBACK_BOOTSTRAP: AppBootstrap = {
  appVersion: "0.1.0",
  buildMode: "development",
  activeTheme: "galaxy",
  offlineDevUnlocked: true,
  sandboxMcDir: "C:/Users/renee/Documents/Web/Nebula-Minecraft-Sandbox",
  launcherDataDir: "C:/Users/renee/Documents/Web/Nebula-Minecraft-Sandbox/.nebula-launcher",
  sandboxExists: false,
  galaxyWallpapers: ["nebula.jpg", "galaxy.jpg", "cosmos.jpg", "starry_night.jpg"],
  instances: [],
  localVersions: [],
  detectedJavas: [],
  accounts: {
    activeAccountId: null,
    offlineUnlocked: true,
    hasVerifiedMicrosoftOwnership: false,
    accounts: [],
  },
  config: DEFAULT_CONFIG,
  electronMigration: {
    electronDir: "",
    electronDetected: false,
    hasSettings: false,
    hasStats: false,
    hasPlaintextAuthTokens: false,
    alreadyMigratedAt: null,
  },
  discordRpc: {
    enabled: true,
    connected: false,
    clientId: "1492726711752851466",
    currentDetails: "En el menú principal",
  },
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

export async function fetchLoaderVersions(
  loader: "fabric" | "quilt",
  mcVersion: string
): Promise<LoaderVersionOption[]> {
  return invoke<LoaderVersionOption[]>("fetch_loader_versions_cmd", {
    loader,
    mcVersion,
  });
}

export async function installLoaderInstance(
  req: InstallLoaderRequest
): Promise<SandboxInstance> {
  return invoke<SandboxInstance>("install_loader_instance_cmd", { req });
}

export async function launchGame(req: LaunchGameRequest): Promise<LaunchStartedResponse> {
  return invoke<LaunchStartedResponse>("launch_game", { req });
}

export async function stopGame(runId?: string | null): Promise<number> {
  return invoke<number>("stop_game", { runId: runId ?? null });
}

export async function startMicrosoftLogin(): Promise<AccountsSnapshot> {
  return invoke<AccountsSnapshot>("start_microsoft_login");
}

export async function cancelMicrosoftLogin(): Promise<void> {
  return invoke<void>("cancel_microsoft_login");
}

export async function selectActiveAccount(accountId: string | null): Promise<AccountsSnapshot> {
  return invoke<AccountsSnapshot>("select_active_account", { accountId });
}

export async function removeSavedAccount(accountId: string): Promise<AccountsSnapshot> {
  return invoke<AccountsSnapshot>("remove_saved_account", { accountId });
}

export async function runElectronMigration(): Promise<ElectronMigrationResult> {
  return invoke<ElectronMigrationResult>("run_electron_migration");
}

export async function updateLauncherConfig(config: LauncherConfig): Promise<LauncherConfig> {
  return invoke<LauncherConfig>("update_launcher_config", { config });
}

export async function setDiscordRpcEnabled(enabled: boolean): Promise<DiscordRpcStatus> {
  return invoke<DiscordRpcStatus>("set_discord_rpc_enabled", { enabled });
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

export async function listenAuthProgress(
  handler: (payload: AuthProgressEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<AuthProgressEvent>("auth-progress", (ev) => handler(ev.payload));
}
