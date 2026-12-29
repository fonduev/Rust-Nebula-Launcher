import { check, type DownloadEvent, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { isTauriRuntime } from "./tauri";

export type UpdaterStage =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "ready"
  | "unavailable"
  | "error";

export interface UpdaterSnapshot {
  stage: UpdaterStage;
  currentVersion: string;
  latestVersion: string | null;
  notes: string | null;
  publishedAt: string | null;
  downloadedBytes: number;
  contentLength: number;
  percent: number | null;
  message: string | null;
}

export function createInitialUpdaterSnapshot(currentVersion: string): UpdaterSnapshot {
  return {
    stage: "idle",
    currentVersion,
    latestVersion: null,
    notes: null,
    publishedAt: null,
    downloadedBytes: 0,
    contentLength: 0,
    percent: null,
    message: null,
  };
}

function isMissingManifestOrOffline(errMsg: string): boolean {
  const lower = errMsg.toLowerCase();
  return (
    lower.includes("404") ||
    lower.includes("not found") ||
    lower.includes("could not fetch") ||
    lower.includes("release json") ||
    lower.includes("error sending request") ||
    lower.includes("dns") ||
    lower.includes("network") ||
    lower.includes("timed out") ||
    lower.includes("timeout")
  );
}

export async function checkNativeUpdate(): Promise<
  | { status: "available"; update: Update }
  | { status: "up-to-date" }
  | { status: "unavailable"; reason: string }
  | { status: "error"; reason: string }
> {
  if (!isTauriRuntime()) {
    return {
      status: "unavailable",
      reason: "Actualizador nativo disponible solo dentro de la app de escritorio.",
    };
  }
  try {
    const update = await check({ timeout: 15_000 });
    if (update) {
      return { status: "available", update };
    }
    return { status: "up-to-date" };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    if (isMissingManifestOrOffline(raw)) {
      return {
        status: "unavailable",
        reason:
          "Sin actualización disponible (latest.json aún no está publicado en la release actual o no hay conexión).",
      };
    }
    return { status: "error", reason: raw };
  }
}

export async function downloadNativeUpdate(
  update: Update,
  onProgress: (downloadedBytes: number, contentLength: number, percent: number | null) => void
): Promise<void> {
  let downloaded = 0;
  let contentLength = 0;
  await update.download((event: DownloadEvent) => {
    switch (event.event) {
      case "Started":
        contentLength = event.data.contentLength ?? 0;
        downloaded = 0;
        onProgress(0, contentLength, contentLength > 0 ? 0 : null);
        break;
      case "Progress":
        downloaded += event.data.chunkLength;
        onProgress(
          downloaded,
          contentLength,
          contentLength > 0 ? Math.min(100, Math.round((downloaded / contentLength) * 100)) : null
        );
        break;
      case "Finished":
        onProgress(downloaded, contentLength || downloaded, 100);
        break;
    }
  });
}

export async function installAndRelaunchUpdate(update: Update): Promise<void> {
  await update.install({ restartAfterInstall: true });
  await relaunch();
}

export function formatMb(bytes: number): string {
  if (!bytes || bytes <= 0) return "0.0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
