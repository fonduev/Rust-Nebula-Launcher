import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";

export type SavedAccountType = "microsoft" | "migratedMicrosoftReauth" | "nebula" | "offline";

export interface StoredAccountMeta {
  id: string;
  username: string;
  uuid: string;
  accountType: SavedAccountType;
  ownsMinecraft: boolean;
  needsReauth: boolean;
  skinUrl?: string | null;
  vaultFile?: string | null;
  linkedMcUuid?: string | null;
  linkedMcUsername?: string | null;
  linkedMcVerified?: boolean;
  updatedAtEpochMs: number;
}

export interface MicrosoftLinkResult {
  account: StoredAccountMeta;
  cloudSynced: boolean;
  notice?: string | null;
}

export interface AccountsSnapshot {
  activeAccountId?: string | null;
  lastSessionMode?: "microsoft" | "nebula" | "local" | null;
  lastLocalUsername?: string | null;
  offlineUnlocked: boolean;
  hasVerifiedMicrosoftOwnership: boolean;
  accounts: StoredAccountMeta[];
}

export interface SessionRestoreResult {
  mode: "microsoft" | "nebula" | "local" | "none";
  account?: StoredAccountMeta | null;
  localUsername?: string | null;
  warning?: string | null;
  sessionInvalidated: boolean;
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
  prependCommand?: string;
  language: string;
  multiInstance: boolean;
  offlineMode?: boolean;
  gpuCompatMode: boolean;
  mesaDriver?: string;
  gpuHighPerf?: boolean;
  highProcessPriority?: boolean;
  discordRpc: boolean;
  closeAction: string;
  closeToTray: boolean;
  autoCloseLauncher: boolean;
  autoUpdate: boolean;
  performanceMode: boolean;
  onboardingCompleted?: boolean;
  walkthroughCompleted?: boolean;
  importDeferred?: boolean;
  importHintPending?: boolean;
  socialShowActivity?: boolean;
  featuredServerAddress?: string;
  customDataDir?: string;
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

export type SupportedLoader = "vanilla" | "fabric" | "quilt" | "forge" | "neoforge" | "optifine";

export interface LoaderVersionOption {
  version: string;
  stable: boolean;
  downloadUrl?: string | null;
  mirrorUrl?: string | null;
}

export interface InstallLoaderRequest {
  loader: Exclude<SupportedLoader, "vanilla">;
  mcVersion: string;
  loaderVersion?: string | null;
  instanceName?: string | null;
  includeFabricOptimizationPack?: boolean;
}

export interface FabricPackInstallReport {
  installed: string[];
  skipped: string[];
  warnings: string[];
}

export interface CurseForgeProxyStatus {
  configured: boolean;
  proxyBaseUrl?: string | null;
  embeddedApiKeyPresent: boolean;
  statusMessage: string;
  contractEndpoints: string[];
}

export interface ModrinthProjectSummary {
  projectId: string;
  slug: string;
  title: string;
  description: string;
  projectType: "modpack" | "mod" | "resourcepack" | "shader" | string;
  author: string;
  downloads: number;
  iconUrl?: string | null;
  latestVersion?: string | null;
  categories: string[];
}

export interface ModrinthFileEntry {
  filename: string;
  url: string;
  primary: boolean;
  size: number;
  sha1?: string | null;
}

export interface ModrinthVersionEntry {
  id: string;
  projectId: string;
  name: string;
  versionNumber: string;
  versionType: string;
  datePublished: string;
  gameVersions: string[];
  loaders: string[];
  files: ModrinthFileEntry[];
}

export interface ModrinthSearchRequest {
  query: string;
  projectType: "modpack" | "mod" | "resourcepack" | "shader";
  mcVersion?: string | null;
  loader?: string | null;
  index?: "relevance" | "downloads" | "newest" | "updated";
  limit?: number;
}

export interface ModrinthInstallResult {
  projectId: string;
  versionId: string;
  versionNumber: string;
  fileName: string;
  targetDir: string;
  bytes: number;
  downloaded: boolean;
  dependenciesInstalled?: string[];
  dependenciesSkipped?: string[];
}

export interface ModpackImportResult {
  format: string;
  instanceFolder: string;
  name: string;
  mcVersion: string;
  loader: string;
  loaderVersion: string;
  downloadedMods: number;
  extractedOverrides: number;
  pendingProxyCfFiles: number;
  warnings: string[];
}

export interface ExportInstanceZipResult {
  outputPath: string;
  entriesCount: number;
  sizeBytes: number;
}

export interface ShareCodeResult {
  code: string;
  source: string;
  name: string;
  onlineMods: number;
  embeddedMods: number;
  configFiles: number;
}

export interface InstalledModEntry {
  filename: string;
  enabled: boolean;
  sizeBytes: number;
  pending: boolean;
  displayName?: string | null;
  version?: string | null;
  icon?: string | null;
}

export interface SavedWorldSummary {
  folderName: string;
  name: string;
  gameType: number;
  gameModeLabel: string;
  hardcore: boolean;
  lastPlayedMs: number;
  versionName: string;
  sizeBytes: number;
  sizeMb: number;
  iconDataUrl?: string | null;
}

export interface WorldArchiveResult {
  worldFolder: string;
  outputPath: string;
  archiveName: string;
  entriesCount: number;
  sizeBytes: number;
}

export interface GameOptions {
  gamma: number;
  fov: number;
  autoJump: boolean;
  mouseSensitivity: number;
  soundCategoryMaster: number;
  renderDistance: number;
  guiScale: number;
  maxFps: number;
  enableVsync: boolean;
  mipmapLevels: number;
  ao: boolean;
  graphicsMode: number;
  particles: number;
  entityShadows: boolean;
  simulationDistance: number;
  totalLines: number;
}

export interface ScreenshotEntry {
  filename: string;
  sizeBytes: number;
  createdMs: number;
  width?: number | null;
  height?: number | null;
  previewDataUrl?: string | null;
}

export interface MultiInstanceScreenshotEntry extends ScreenshotEntry {
  instanceFolder: string;
  instanceName: string;
}

export interface SavedServerEntry {
  name: string;
  ip: string;
  acceptTextures?: boolean | null;
  hidden?: boolean | null;
  iconDataUrl?: string | null;
}

export interface ServerPingResult {
  ip: string;
  host: string;
  port: number;
  online: boolean;
  latencyMs?: number | null;
  versionName?: string | null;
  protocol?: number | null;
  playersOnline?: number | null;
  playersMax?: number | null;
  motd?: string | null;
  favicon?: string | null;
  error?: string | null;
}

export interface ClothingItem {
  id: string;
  name: string;
  category: string;
  icon: string;
  file: string;
  desc: string;
}

export interface FetchedSkinResult {
  username: string;
  uuid: string;
  model: "classic" | "slim" | string;
  width: number;
  height: number;
  dataUrl: string;
  usedExampleUuid: boolean;
}

export interface SavedSkinResult {
  path: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface GpuInfo {
  name: string;
  vramMb?: number | null;
}

export interface SystemHardwareInfo {
  cpuName: string;
  cpuCores: number;
  cpuPhysicalCores?: number | null;
  cpuUsagePercent: number;
  cpuFrequencyMhz: number;
  gpus: GpuInfo[];
  ramTotalMb: number;
  ramUsedMb: number;
  ramUsagePercent: number;
  uptimeSeconds: number;
  osVersion: string;
  cpuArch: string;
}

export interface SessionHistoryEntry {
  date: string;
  durationMinutes: number;
  durationSeconds?: number | null;
  startTime: number;
  endTime: number;
  version: string;
}

export interface VersionStatsEntry {
  lastPlayed: string;
  name: string;
  playTimeMinutes: number;
  sessions: number;
}

export interface DailyPlaytimePoint {
  dateKey: string;
  label: string;
  minutes: number;
  sessions: number;
}

export interface StatsDashboard {
  firstLaunchDate?: string | null;
  lastPlayedDate?: string | null;
  totalPlayTimeMinutes: number;
  totalSessions: number;
  last7DaysMinutes: number;
  last7DaysSessions: number;
  daily7Days: DailyPlaytimePoint[];
  topVersions: VersionStatsEntry[];
  recentSessions: SessionHistoryEntry[];
}

export interface CleanerEntry {
  relPath: string;
  scope: string;
  category: "cache" | "temp" | string;
  sizeBytes: number;
}

export interface CleanerGroupSummary {
  scope: string;
  fileCount: number;
  sizeBytes: number;
}

export interface CleanerPreview {
  items: CleanerEntry[];
  byScope: CleanerGroupSummary[];
  totalFiles: number;
  totalBytes: number;
  protectedFolders: string[];
}

export interface CleanerRejected {
  relPath: string;
  reason: string;
}

export interface CleanerResult {
  deletedFiles: number;
  freedBytes: number;
  rejectedPaths: CleanerRejected[];
  errors: string[];
}

export type SocialPresenceStatus = "online" | "playing" | "away" | "offline";

export interface SocialFriend {
  id: string;
  username: string;
  displayName: string;
  status: SocialPresenceStatus;
  currentActivity: string;
  lastSeenLabel: string;
  serverHint?: string | null;
}

export interface SocialFriendRequest {
  id: string;
  username: string;
  direction: "incoming" | "outgoing" | string;
  sentAtLabel: string;
  mutualFriends: number;
}

export interface SocialChatMessage {
  id: string;
  peerId: string;
  sender: string;
  isSelf: boolean;
  content: string;
  timestampLabel: string;
}

export interface SocialApiEndpoint {
  method: string;
  path: string;
  summary: string;
}

export interface SocialApiContract {
  baseUrl: string;
  implemented: boolean;
  note: string;
  endpoints: SocialApiEndpoint[];
}

export interface SocialSnapshot {
  profileName: string;
  selfStatus: SocialPresenceStatus;
  friends: SocialFriend[];
  requests: SocialFriendRequest[];
  messages: SocialChatMessage[];
  contract: SocialApiContract;
}

export interface AutoLaunchInstanceEvent {
  folderName: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  channel: string;
  publishedAt: string;
  notes: string;
  downloadUrl: string;
  sha256?: string | null;
  isMockSource: boolean;
  sourceLabel: string;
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
  javaPath?: string | null;
  requiredJavaMajor: number;
  customBannerUrl?: string | null;
  customIconUrl?: string | null;
  description?: string | null;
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

export interface JavaDownloadProgressEvent {
  majorVersion: number;
  stage: string;
  message: string;
  bytesDownloaded: number;
  totalBytes: number;
  percent: number;
}

export interface AppBootstrap {
  platform: string;
  nativeUpdates: boolean;
  sessionStorageFallback?: boolean;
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
  systemRamTotalMb: number;
  recommendedRamMb: number;
  accounts: AccountsSnapshot;
  config: LauncherConfig;
  electronMigration: ElectronMigrationStatus;
  discordRpc: DiscordRpcStatus;
}

export interface NebulaAuthResponse {
  needsEmailConfirmation: boolean;
  message: string;
  account?: StoredAccountMeta | null;
  snapshot: AccountsSnapshot;
}

export type LaunchAccountPayload =
  | {
      mode: "offline";
      username: string;
    }
  | {
      mode: "nebula";
      accountId: string;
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
  tzOffsetMinutes?: number | null;
  connectServer?: string | null;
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
  isOfflineSession?: boolean;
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

export async function openExternalUrl(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) {
    throw new Error(`URL externa rechazada: ${url}`);
  }
  if (isTauriRuntime()) {
    try {
      await openUrl(url);
    } catch (err) {
      console.error("[openExternalUrl] tauri-plugin-opener error:", url, err);
      throw err;
    }
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

const DEFAULT_CONFIG: LauncherConfig = {
  ramMb: 4096,
  ramMinMb: 512,
  javaPath: "",
  jvmFlags: [],
  jvmArgsRaw: "",
  language: "es",
  multiInstance: true,
  offlineMode: false,
  gpuCompatMode: false,
  mesaDriver: "d3d12",
  gpuHighPerf: false,
  discordRpc: true,
  closeAction: "ask",
  closeToTray: false,
  autoCloseLauncher: false,
  autoUpdate: true,
  performanceMode: false,
  migratedFromElectronAt: null,
  omittedPlaintextSecretsCount: 0,
};

const FALLBACK_BOOTSTRAP: AppBootstrap = {
  appVersion: "0.1.0",
  buildMode: "development",
  platform: "preview",
  nativeUpdates: false,
  activeTheme: "galaxy",
  offlineDevUnlocked: true,
  sandboxMcDir: "Nebula-Minecraft-Sandbox",
  launcherDataDir: "Nebula-Minecraft-Sandbox/.nebula-launcher",
  sandboxExists: false,
  galaxyWallpapers: ["nebula.jpg", "galaxy.jpg", "cosmos.jpg", "starry_night.jpg"],
  instances: [],
  localVersions: [],
  detectedJavas: [],
  systemRamTotalMb: 0,
  recommendedRamMb: 4096,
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
  loader: Exclude<SupportedLoader, "vanilla">,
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

export async function getCurseForgeProxyStatus(): Promise<CurseForgeProxyStatus> {
  return invoke<CurseForgeProxyStatus>("get_curseforge_proxy_status");
}

export async function searchModrinth(
  req: ModrinthSearchRequest
): Promise<ModrinthProjectSummary[]> {
  return invoke<ModrinthProjectSummary[]>("search_modrinth_cmd", { req });
}

export async function getModrinthVersions(
  projectId: string,
  mcVersion?: string | null,
  loader?: string | null
): Promise<ModrinthVersionEntry[]> {
  return invoke<ModrinthVersionEntry[]>("get_modrinth_versions_cmd", {
    projectId,
    mcVersion: mcVersion ?? null,
    loader: loader ?? null,
  });
}

export async function installModrinthProject(params: {
  instanceFolder: string;
  projectId: string;
  projectType: "mod" | "resourcepack" | "shader";
  versionId?: string | null;
  mcVersion?: string | null;
  loader?: string | null;
  installDeps?: boolean;
}): Promise<ModrinthInstallResult> {
  return invoke<ModrinthInstallResult>("install_modrinth_project_cmd", {
    instanceFolder: params.instanceFolder,
    projectId: params.projectId,
    projectType: params.projectType,
    versionId: params.versionId ?? null,
    mcVersion: params.mcVersion ?? null,
    loader: params.loader ?? null,
    installDeps: params.installDeps ?? true,
  });
}

export async function installModrinthModpack(params: {
  projectId: string;
  versionId?: string | null;
  customName?: string | null;
  mcVersion?: string | null;
  loader?: string | null;
}): Promise<ModpackImportResult> {
  return invoke<ModpackImportResult>("install_modrinth_modpack_cmd", {
    projectId: params.projectId,
    versionId: params.versionId ?? null,
    customName: params.customName ?? null,
    mcVersion: params.mcVersion ?? null,
    loader: params.loader ?? null,
  });
}

export async function importLocalModpackPath(
  filePath: string,
  customName?: string | null
): Promise<ModpackImportResult> {
  return invoke<ModpackImportResult>("import_local_modpack_path_cmd", {
    filePath,
    customName: customName ?? null,
  });
}

export async function importLocalModpackBase64(
  dataBase64: string,
  customName?: string | null
): Promise<ModpackImportResult> {
  return invoke<ModpackImportResult>("import_local_modpack_base64_cmd", {
    dataBase64,
    customName: customName ?? null,
  });
}

export async function exportInstanceZip(
  instanceFolder: string
): Promise<ExportInstanceZipResult> {
  return invoke<ExportInstanceZipResult>("export_instance_zip_cmd", { instanceFolder });
}

export async function generateShareCode(instanceFolder: string): Promise<ShareCodeResult> {
  return invoke<ShareCodeResult>("generate_share_code_cmd", { instanceFolder });
}

export async function redeemShareCode(code: string): Promise<ModpackImportResult> {
  return invoke<ModpackImportResult>("redeem_share_code_cmd", { code });
}

export interface ClientState {
  installed: boolean;
  disabled: boolean;
  connected: boolean;
  running: boolean;
  hud: "ready" | "missing" | "unsupported" | "";
  modules: { id: string; title: string; active: boolean | null; desired: boolean }[];
}

export function nebulaClient(instanceFolder: string, action: "status" | "install" | "set", module?: string, enabled?: boolean) {
  return invoke<ClientState>("nebula_client_cmd", { instanceFolder, action, module: module ?? null, enabled: enabled ?? null });
}

export async function importInstanceMod(instanceFolder: string, file: File): Promise<InstalledModEntry> {
  if (file.size > 256 * 1024 * 1024) throw new Error("El mod supera los 256 MB.");
  const encode = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
  return invoke<InstalledModEntry>("import_instance_mod_cmd", await file.arrayBuffer(), {
    headers: { "x-instance": encode(instanceFolder), "x-filename": encode(file.name) },
  });
}

export async function listInstanceMods(instanceFolder: string): Promise<InstalledModEntry[]> {
  return invoke<InstalledModEntry[]>("list_instance_mods_cmd", { instanceFolder });
}

export async function toggleInstanceMod(
  instanceFolder: string,
  filename: string
): Promise<InstalledModEntry> {
  return invoke<InstalledModEntry>("toggle_instance_mod_cmd", { instanceFolder, filename });
}

export async function quarantineInstanceMod(
  instanceFolder: string,
  filename: string
): Promise<string> {
  return invoke<string>("quarantine_instance_mod_cmd", { instanceFolder, filename });
}

export async function deleteInstanceMod(instanceFolder: string, filename: string): Promise<void> {
  return invoke<void>("delete_instance_mod_cmd", { instanceFolder, filename });
}

export async function deleteInstance(instanceFolder: string): Promise<void> {
  return invoke<void>("delete_instance_cmd", { instanceFolder });
}

export async function listInstanceWorlds(instanceFolder: string): Promise<SavedWorldSummary[]> {
  return invoke<SavedWorldSummary[]>("list_instance_worlds_cmd", { instanceFolder });
}

export async function backupWorld(
  instanceFolder: string,
  worldFolder: string
): Promise<WorldArchiveResult> {
  return invoke<WorldArchiveResult>("backup_world_cmd", { instanceFolder, worldFolder });
}

export async function exportWorld(
  instanceFolder: string,
  worldFolder: string,
  destPath?: string | null
): Promise<WorldArchiveResult> {
  return invoke<WorldArchiveResult>("export_world_cmd", {
    instanceFolder,
    worldFolder,
    destPath: destPath ?? null,
  });
}

export async function getGameOptions(instanceFolder: string): Promise<GameOptions> {
  return invoke<GameOptions>("get_game_options_cmd", { instanceFolder });
}

export async function saveGameOptions(
  instanceFolder: string,
  options: GameOptions
): Promise<GameOptions> {
  return invoke<GameOptions>("save_game_options_cmd", { instanceFolder, options });
}

export async function applyFpsPreset(instanceFolder: string): Promise<GameOptions> {
  return invoke<GameOptions>("apply_fps_preset_cmd", { instanceFolder });
}

export async function listScreenshots(instanceFolder: string): Promise<ScreenshotEntry[]> {
  return invoke<ScreenshotEntry[]>("list_screenshots_cmd", { instanceFolder });
}

export async function listAllScreenshots(): Promise<MultiInstanceScreenshotEntry[]> {
  return invoke<MultiInstanceScreenshotEntry[]>("list_all_screenshots_cmd");
}

export async function copyScreenshot(instanceFolder: string, filename: string): Promise<void> {
  return invoke<void>("copy_screenshot_cmd", { instanceFolder, filename });
}

export async function uploadScreenshotCatbox(
  instanceFolder: string,
  filename: string
): Promise<string> {
  return invoke<string>("upload_screenshot_catbox_cmd", { instanceFolder, filename });
}

export async function listInstanceServers(instanceFolder: string): Promise<SavedServerEntry[]> {
  return invoke<SavedServerEntry[]>("list_instance_servers_cmd", { instanceFolder });
}

export async function pingServerSlp(addr: string): Promise<ServerPingResult> {
  return invoke<ServerPingResult>("ping_server_slp_cmd", { addr });
}

export async function addInstanceServer(
  instanceFolder: string,
  name: string,
  ip: string,
  acceptTextures: boolean | null
): Promise<SavedServerEntry[]> {
  return invoke<SavedServerEntry[]>("add_instance_server_cmd", {
    instanceFolder,
    name,
    ip,
    acceptTextures,
  });
}

export async function updateInstanceServer(
  instanceFolder: string,
  index: number,
  name: string,
  ip: string,
  acceptTextures: boolean | null
): Promise<SavedServerEntry[]> {
  return invoke<SavedServerEntry[]>("update_instance_server_cmd", {
    instanceFolder,
    index,
    name,
    ip,
    acceptTextures,
  });
}

export async function deleteInstanceServer(
  instanceFolder: string,
  index: number
): Promise<SavedServerEntry[]> {
  return invoke<SavedServerEntry[]>("delete_instance_server_cmd", {
    instanceFolder,
    index,
  });
}

export async function reorderInstanceServers(
  instanceFolder: string,
  fromIndex: number,
  toIndex: number
): Promise<SavedServerEntry[]> {
  return invoke<SavedServerEntry[]>("reorder_instance_servers_cmd", {
    instanceFolder,
    fromIndex,
    toIndex,
  });
}

export async function validateSkinPng(dataBase64: string): Promise<[number, number]> {
  return invoke<[number, number]>("validate_skin_png_cmd", { dataBase64 });
}

export async function fetchMojangSkin(query: string): Promise<FetchedSkinResult> {
  return invoke<FetchedSkinResult>("fetch_mojang_skin_cmd", { query });
}

export async function saveLocalSkin(dataBase64: string): Promise<SavedSkinResult> {
  return invoke<SavedSkinResult>("save_local_skin_cmd", { dataBase64 });
}

export async function loadLocalSkin(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>("load_local_skin_cmd");
}

export async function uploadSkinToMojang(
  accountId: string,
  variant: "classic" | "slim",
  dataBase64: string
): Promise<string> {
  return invoke<string>("upload_skin_to_mojang_cmd", { accountId, variant, dataBase64 });
}

export async function getSystemHardware(): Promise<SystemHardwareInfo> {
  return invoke<SystemHardwareInfo>("get_system_hardware_cmd");
}

export interface InstanceDiskUsage {
  folderName: string;
  name: string;
  totalBytes: number;
  savesBytes: number;
  modsBytes: number;
  otherBytes: number;
}

export async function getStatsDashboard(tzOffsetMinutes?: number): Promise<StatsDashboard> {
  return invoke<StatsDashboard>("get_stats_dashboard_cmd", {
    tzOffsetMinutes: tzOffsetMinutes ?? new Date().getTimezoneOffset(),
  });
}

export async function resetStats(): Promise<void> {
  return invoke<void>("reset_stats_cmd");
}

export async function getInstancesDiskUsage(): Promise<InstanceDiskUsage[]> {
  return invoke<InstanceDiskUsage[]>("get_instances_disk_usage_cmd");
}

export async function performCloseAction(
  action: "tray" | "exit",
  remember: boolean
): Promise<void> {
  return invoke<void>("perform_close_action_cmd", { action, remember });
}

export async function listenCloseRequestedAsk(handler: () => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen("close-requested-ask", () => handler());
}

export async function previewCleanup(): Promise<CleanerPreview> {
  return invoke<CleanerPreview>("preview_cleanup_cmd");
}

export async function executeCleanup(relPaths?: string[]): Promise<CleanerResult> {
  return invoke<CleanerResult>("execute_cleanup_cmd", {
    relPaths: relPaths ?? null,
  });
}

export async function getSocialSnapshot(profileName?: string): Promise<SocialSnapshot> {
  return invoke<SocialSnapshot>("get_social_snapshot_cmd", {
    profileName: profileName ?? null,
  });
}

export async function consumePendingAutoLaunch(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>("consume_pending_auto_launch_cmd");
}

export async function consumePendingEmailVerified(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>("consume_pending_email_verified_cmd");
}

export async function listenEmailVerified(handler: () => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen("nebula://email-verified", () => handler());
}

export async function listenAutoLaunchInstance(
  handler: (payload: AutoLaunchInstanceEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<AutoLaunchInstanceEvent>("auto-launch-instance", (ev) => handler(ev.payload));
}

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  return invoke<UpdateCheckResult>("check_for_updates_cmd");
}

export async function nebulaSignup(
  email: string,
  password: string,
  username: string
): Promise<NebulaAuthResponse> {
  return invoke<NebulaAuthResponse>("nebula_signup_cmd", { email, password, username });
}

export async function nebulaLogin(
  email: string,
  password: string
): Promise<NebulaAuthResponse> {
  return invoke<NebulaAuthResponse>("nebula_login_cmd", { email, password });
}

export async function uploadNebulaSkin(
  accountId: string,
  dataBase64: string,
  skinModel: "classic" | "slim" = "classic"
): Promise<StoredAccountMeta> {
  return invoke<StoredAccountMeta>("upload_nebula_skin_cmd", {
    accountId,
    dataBase64,
    skinModel,
  });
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

export async function restoreActiveSession(): Promise<SessionRestoreResult> {
  if (!isTauriRuntime()) {
    return { mode: "none", account: null, localUsername: null, warning: null, sessionInvalidated: false };
  }
  return invoke<SessionRestoreResult>("restore_active_session_cmd");
}

export async function setLocalSession(username: string): Promise<AccountsSnapshot> {
  return invoke<AccountsSnapshot>("set_local_session_cmd", { username });
}

export async function clearActiveSession(): Promise<AccountsSnapshot> {
  return invoke<AccountsSnapshot>("clear_active_session_cmd");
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

export type CrashCategory =
  | "javaVersion"
  | "openGlGpu"
  | "ram"
  | "modConflict"
  | "networkDownload"
  | "unknown";

export interface DuplicateModPair {
  modKey: string;
  files: string[];
}

export interface CrashReport {
  runId: string;
  instanceName: string;
  instanceFolder: string;
  versionId: string;
  exitCode?: number | null;
  category: CrashCategory;
  categoryLabel: string;
  summary: string;
  suggestion: string;
  recommendedAction?: "download-java" | "open-mods" | "adjust-ram" | "export-diagnostics" | string | null;
  logExcerpt: string;
  hsErrPath?: string | null;
  duplicateMods: DuplicateModPair[];
  detectedAtMs: number;
}

export interface DiagnosticsExportResult {
  zipPath: string;
  sizeBytes: number;
  includedFiles: string[];
}

export interface ExternalLaunchersStatus {
  minecraftDetected: boolean;
  modrinthDetected: boolean;
  prismDetected: boolean;
}

export interface UnusedVersionEntry {
  id: string;
  sizeBytes: number;
}

export async function exportDiagnosticsZip(destDir?: string | null): Promise<DiagnosticsExportResult> {
  return invoke<DiagnosticsExportResult>("export_diagnostics_zip_cmd", {
    destDir: destDir ?? null,
  });
}

export async function exportProfileJson(accountId?: string | null, destDir?: string | null): Promise<string> {
  return invoke<string>("export_profile_json_cmd", {
    accountId: accountId ?? null,
    destDir: destDir ?? null,
  });
}

export async function detectExternalLaunchers(): Promise<ExternalLaunchersStatus> {
  if (!isTauriRuntime()) {
    return { minecraftDetected: false, modrinthDetected: false, prismDetected: false };
  }
  return invoke<ExternalLaunchersStatus>("detect_external_launchers_cmd");
}

export async function scanUnusedVersions(): Promise<UnusedVersionEntry[]> {
  if (!isTauriRuntime()) return [];
  return invoke<UnusedVersionEntry[]>("scan_unused_versions_cmd");
}

export async function cleanUnusedVersions(ids: string[]): Promise<CleanerResult> {
  return invoke<CleanerResult>("clean_unused_versions_cmd", { ids });
}

export async function pickDirectory(initialDir?: string | null): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>("pick_directory_cmd", { initialDir: initialDir ?? null });
}

export async function openDirectory(path: string): Promise<string> {
  return invoke<string>("open_directory_cmd", { path });
}

export interface DetectedExternalInstance {
  id: string;
  source: string;
  sourceLabel: string;
  name: string;
  path: string;
  mcVersion?: string | null;
  loader?: string | null;
  loaderVersion?: string | null;
  ramMb?: number | null;
  hasWorlds: boolean;
  hasMods: boolean;
  hasConfig: boolean;
  hasScripts: boolean;
  hasResourcepacks: boolean;
  hasShaders: boolean;
  hasScreenshots: boolean;
  hasServers: boolean;
  hasOptions: boolean;
}

export interface ImportSelection {
  worlds: boolean;
  mods: boolean;
  config: boolean;
  scripts: boolean;
  resourcepacks: boolean;
  shaders: boolean;
  screenshots: boolean;
  servers: boolean;
  options: boolean;
}

export interface ImportInstanceResult {
  instanceFolder: string;
  instanceName: string;
  worldsCopied: number;
  modsCopied: number;
  configCopied: number;
  scriptsCopied: number;
  resourcepacksCopied: number;
  shadersCopied: number;
  screenshotsCopied: number;
  serversCopied: boolean;
  optionsCopied: boolean;
  skippedExisting: number;
  warnings: string[];
}

export interface ModUpdateEntry {
  currentFilename: string;
  projectId: string;
  currentVersion: string;
  latestVersion: string;
  latestVersionId: string;
  latestFilename: string;
  downloadUrl: string;
  size: number;
  sha1: string;
  sha512?: string | null;
}

export interface ModBulkUpdateResult {
  updated: string[];
  skipped: string[];
  failed?: string | null;
  rolledBack: boolean;
}

export async function detectExternalInstances(): Promise<DetectedExternalInstance[]> {
  if (!isTauriRuntime()) return [];
  return invoke<DetectedExternalInstance[]>("detect_external_instances_cmd");
}

export async function importExternalInstance(params: {
  sourcePath: string;
  targetName: string;
  mcVersion: string;
  loader: string;
  loaderVersion?: string | null;
  selection: ImportSelection;
  overwriteExisting?: boolean;
}): Promise<ImportInstanceResult> {
  return invoke<ImportInstanceResult>("import_external_instance_cmd", {
    sourcePath: params.sourcePath,
    targetName: params.targetName,
    mcVersion: params.mcVersion,
    loader: params.loader,
    loaderVersion: params.loaderVersion ?? null,
    selection: params.selection,
    overwriteExisting: params.overwriteExisting ?? false,
  });
}

export async function checkInstanceModUpdates(
  instanceFolder: string,
  mcVersion: string,
  loader: string
): Promise<ModUpdateEntry[]> {
  if (!isTauriRuntime()) return [];
  return invoke<ModUpdateEntry[]>("check_instance_mod_updates_cmd", {
    instanceFolder,
    mcVersion,
    loader,
  });
}

export async function updateInstanceMods(
  instanceFolder: string,
  updates: ModUpdateEntry[]
): Promise<ModBulkUpdateResult> {
  return invoke<ModBulkUpdateResult>("update_instance_mods_cmd", {
    instanceFolder,
    updates,
  });
}

export async function exportInstanceMrpack(
  instanceFolder: string,
  includeOverrides = true
): Promise<ExportInstanceZipResult> {
  return invoke<ExportInstanceZipResult>("export_instance_mrpack_cmd", {
    instanceFolder,
    includeOverrides,
  });
}

export type ExportFormatId =
  | "mrpack"
  | "curseforge"
  | "prism"
  | "gdlpack"
  | "server"
  | "backup"
  | "world"
  | "modlist";

export interface ExportOptions {
  format: ExportFormatId;
  outputPath?: string | null;
  includeMods?: boolean;
  includeConfig?: boolean;
  includeDefaultconfigs?: boolean;
  includeKubejs?: boolean;
  includeScripts?: boolean;
  includeDatapacks?: boolean;
  includeResourcepacks?: boolean;
  includeShaderpacks?: boolean;
  includeOptions?: boolean;
  includeServers?: boolean;
  includeSaves?: boolean;
  includeScreenshots?: boolean;
  includeLogs?: boolean;
  includeUnresolvedInOverrides?: boolean;
  serverOutputAsFolder?: boolean;
  worldName?: string | null;
  modlistFormat?: "html" | "md" | "csv" | "json" | "txt";
  gameRunning?: boolean;
  confirmedRunningSaves?: boolean;
  excludeClientModFiles?: string[];
}

export interface ExportSuiteResult {
  format: string;
  outputPath: string;
  entriesCount: number;
  sizeBytes: number;
  skippedClientMods: string[];
  ambiguousMods: string[];
  unresolvedMods: string[];
  warnings: string[];
  curseforgeNotice?: string | null;
}

export async function nebulaVerifyOtp(email: string, otpCode: string): Promise<string> {
  return invoke<string>("nebula_verify_otp_cmd", { email, otpCode });
}

export interface ServerPackPreview {
  included: string[];
  clientOnly: string[];
  ambiguous: string[];
}

export async function previewServerPackMods(instanceFolder: string): Promise<ServerPackPreview> {
  if (!isTauriRuntime()) return { included: [], clientOnly: [], ambiguous: [] };
  return invoke<ServerPackPreview>("preview_server_pack_mods_cmd", { instanceFolder });
}

export async function pickSaveFile(defaultName: string, extension: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>("pick_save_file_cmd", { defaultName, extension });
}

export async function exportUniversal(
  instanceFolder: string,
  options: ExportOptions
): Promise<ExportSuiteResult> {
  return invoke<ExportSuiteResult>("export_universal_cmd", { instanceFolder, options });
}

export async function importUniversalPackBase64(
  zipBase64: string,
  customName?: string | null
): Promise<ModpackImportResult> {
  return invoke<ModpackImportResult>("import_universal_pack_cmd", {
    zipBase64,
    customName: customName ?? null,
  });
}

export async function listenGameCrash(
  handler: (payload: CrashReport) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<CrashReport>("game-crash-detected", (ev) => handler(ev.payload));
}

export async function setInstanceJavaPath(
  instanceFolder: string,
  javaPath: string | null
): Promise<SandboxInstance> {
  return invoke<SandboxInstance>("set_instance_java_path_cmd", {
    instanceFolder,
    javaPath,
  });
}

export async function downloadAdoptiumJava(majorVersion: number): Promise<JavaRuntime> {
  return invoke<JavaRuntime>("download_adoptium_java_cmd", { majorVersion });
}

export async function getVersionPanoramas(
  mcVersions: string[]
): Promise<Record<string, string>> {
  if (!isTauriRuntime() || mcVersions.length === 0) return {};
  return invoke<Record<string, string>>("get_version_panoramas_cmd", { mcVersions });
}

export async function listenJavaDownloadProgress(
  handler: (payload: JavaDownloadProgressEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<JavaDownloadProgressEvent>("java-download-progress", (ev) => handler(ev.payload));
}

export type InstanceFolderTarget = "instance" | "mods" | "screenshots" | "saves" | "world";

export async function openInstanceFolder(
  instanceFolder: string,
  target: InstanceFolderTarget,
  subName?: string | null
): Promise<string> {
  return invoke<string>("open_instance_folder_cmd", {
    instanceFolder,
    target,
    subName: subName ?? null,
  });
}

export async function backupAllWorlds(instanceFolder: string): Promise<WorldArchiveResult> {
  return invoke<WorldArchiveResult>("backup_all_worlds_cmd", { instanceFolder });
}

export async function deleteWorld(instanceFolder: string, worldFolder: string): Promise<void> {
  return invoke<void>("delete_world_cmd", { instanceFolder, worldFolder });
}

export async function deleteScreenshot(instanceFolder: string, filename: string): Promise<void> {
  return invoke<void>("delete_screenshot_cmd", { instanceFolder, filename });
}

export async function revealScreenshot(instanceFolder: string, filename: string): Promise<void> {
  return invoke<void>("reveal_screenshot_cmd", { instanceFolder, filename });
}

export async function nebulaResetPassword(email: string): Promise<string> {
  return invoke<string>("nebula_reset_password_cmd", { email });
}

export async function nebulaResendVerification(email: string): Promise<string> {
  return invoke<string>("nebula_resend_verification_cmd", { email });
}

export async function updateNebulaUsername(
  accountId: string,
  newUsername: string
): Promise<StoredAccountMeta> {
  return invoke<StoredAccountMeta>("update_nebula_username_cmd", {
    accountId,
    newUsername,
  });
}

export async function linkMicrosoftToNebula(
  nebulaAccountId: string,
  msAccountId: string
): Promise<MicrosoftLinkResult> {
  return invoke<MicrosoftLinkResult>("link_microsoft_to_nebula_cmd", {
    nebulaAccountId,
    msAccountId,
  });
}

export async function unlinkMicrosoftFromNebula(
  nebulaAccountId: string
): Promise<MicrosoftLinkResult> {
  return invoke<MicrosoftLinkResult>("unlink_microsoft_from_nebula_cmd", {
    nebulaAccountId,
  });
}

export interface VulkanStatus {
  supported: boolean;
  dllPath?: string | null;
  vulkaninfoAvailable: boolean;
}

export interface RenderModConflict {
  ruleId: string;
  modALabel: string;
  modAFile: string;
  modBLabel: string;
  modBFile: string;
  reason: string;
}

export interface Mesa3dStatus {
  installed: boolean;
  installDir: string;
  opengl32Path?: string | null;
  opengl32Bytes: number;
  hasNativeExtractor: boolean;
}

export interface GpuDiagnosticsSnapshot {
  launcherExePath: string;
  launcherGpuPref?: string | null;
  vulkan: VulkanStatus;
  mesa3d: Mesa3dStatus;
}

export async function getGpuDiagnostics(): Promise<GpuDiagnosticsSnapshot> {
  return invoke<GpuDiagnosticsSnapshot>("get_gpu_diagnostics_cmd");
}

export async function setLauncherHighPerfGpu(enabled: boolean): Promise<string | null> {
  return invoke<string | null>("set_launcher_high_perf_gpu_cmd", { enabled });
}

export async function detectRenderModConflicts(
  instanceFolder: string
): Promise<RenderModConflict[]> {
  return invoke<RenderModConflict[]>("detect_render_mod_conflicts_cmd", { instanceFolder });
}

export async function downloadMesa3dCompat(driver?: "d3d12" | "llvmpipe"): Promise<Mesa3dStatus> {
  return invoke<Mesa3dStatus>("download_mesa3d_compat_cmd", { driver: driver ?? null });
}

export async function disableMesa3dCompat(uninstall: boolean): Promise<Mesa3dStatus> {
  return invoke<Mesa3dStatus>("disable_mesa3d_compat_cmd", { uninstall });
}

export async function cancelDownload(): Promise<void> {
  return invoke<void>("cancel_download_cmd");
}

export async function installFabricFpsBoost(
  instanceFolder: string
): Promise<FabricPackInstallReport> {
  return invoke<FabricPackInstallReport>("install_fabric_fps_boost_cmd", { instanceFolder });
}

export async function listQuarantinedMods(instanceFolder: string): Promise<InstalledModEntry[]> {
  return invoke<InstalledModEntry[]>("list_quarantined_mods_cmd", { instanceFolder });
}

export async function restoreQuarantinedMod(
  instanceFolder: string,
  filename: string
): Promise<InstalledModEntry> {
  return invoke<InstalledModEntry>("restore_quarantined_mod_cmd", { instanceFolder, filename });
}

export async function deleteQuarantinedMod(
  instanceFolder: string,
  filename: string
): Promise<void> {
  return invoke<void>("delete_quarantined_mod_cmd", { instanceFolder, filename });
}

export interface NebulaFrontendSession {
  supabaseUrl: string;
  publishableKey: string;
  accessToken: string;
  refreshToken: string;
  expiresAtEpochMs: number;
  userId: string;
  username: string;
}

export async function getNebulaRealtimeSession(accountId: string): Promise<NebulaFrontendSession> {
  return invoke<NebulaFrontendSession>("get_nebula_realtime_session_cmd", { accountId });
}

export async function updateInstanceAppearance(params: {
  instanceFolder: string;
  description?: string | null;
  bannerInput?: string | null;
  iconInput?: string | null;
}): Promise<SandboxInstance> {
  return invoke<SandboxInstance>("update_instance_appearance_cmd", {
    instanceFolder: params.instanceFolder,
    description: params.description ?? null,
    bannerInput: params.bannerInput ?? null,
    iconInput: params.iconInput ?? null,
  });
}
