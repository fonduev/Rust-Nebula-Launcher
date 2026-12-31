import React, { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Download,
  Folder,
  FolderOpen,
  Globe,
  MemoryStick,
  RefreshCw,
  X,
} from "lucide-react";
import {
  detectExternalLaunchers,
  openDirectory,
  pickDirectory,
  type ExternalLaunchersStatus,
  type JavaDownloadProgressEvent,
  type JavaRuntime,
} from "../../lib/tauri";
import {
  isLaunchIntroEnabled,
  setLaunchIntroEnabled,
} from "../layout/SplashIntro";
import { appT } from "../../i18n/app";

export interface OnboardingSaveValues {
  language: string;
  ramMb: number;
  customDataDir: string;
  performanceMode: boolean;
  showWallpaper: boolean;
}

interface OnboardingModalProps {
  open: boolean;
  initialLanguage: string;
  initialRamMb: number;
  recommendedRamMb: number;
  systemRamTotalMb: number;
  currentDataDir: string;
  customDataDir: string;
  initialPerformanceMode: boolean;
  initialShowWallpaper: boolean;
  detectedJavas: JavaRuntime[];
  onDownloadJava?: (majorVersion: number) => Promise<void>;
  javaDownloadingMajor?: number | null;
  javaDownloadProgress?: JavaDownloadProgressEvent | null;
  javaDownloadError?: string | null;
  onSkip: () => void;
  onComplete: (values: OnboardingSaveValues) => void;
  onDeferImport?: (values: OnboardingSaveValues) => void;
  onOpenImporter?: () => void;
}

const CompactSwitch: React.FC<{
  checked: boolean;
  onClick: () => void;
  label: string;
  description?: string;
}> = ({ checked, onClick, label, description }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={onClick}
    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-[8px] border border-[#1F1F23] bg-[#09090B] px-3 py-2.5 text-left transition-colors hover:border-[#27272A]"
  >
    <div className="min-w-0">
      <div className="text-xs font-medium text-[#FAFAFA]">{label}</div>
      {description && (
        <div className="text-[11px] text-[#71717A]">{description}</div>
      )}
    </div>
    <span
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
        checked ? "border-[#FAFAFA] bg-[#FAFAFA]" : "border-[#27272A] bg-[#18181B]"
      }`}
    >
      <span
        className={`h-3.5 w-3.5 rounded-full transition-transform ${
          checked ? "translate-x-4 bg-[#09090B]" : "translate-x-0.5 bg-[#71717A]"
        }`}
      />
    </span>
  </button>
);

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  open,
  initialLanguage,
  initialRamMb,
  recommendedRamMb,
  systemRamTotalMb,
  currentDataDir,
  customDataDir,
  initialPerformanceMode,
  initialShowWallpaper,
  detectedJavas,
  onDownloadJava,
  javaDownloadingMajor = null,
  javaDownloadProgress = null,
  javaDownloadError = null,
  onSkip,
  onComplete,
  onDeferImport,
  onOpenImporter,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [language, setLanguage] = useState(initialLanguage === "en" ? "en" : "es");
  const [showWallpaper, setShowWallpaper] = useState(initialShowWallpaper);
  const [launchIntroOn, setLaunchIntroOn] = useState<boolean>(() => isLaunchIntroEnabled());
  const [performanceMode, setPerformanceMode] = useState(initialPerformanceMode);
  const [ramMb, setRamMb] = useState(initialRamMb || recommendedRamMb || 4096);
  const [dataDirDraft, setDataDirDraft] = useState(customDataDir || currentDataDir);
  const [folderMsg, setFolderMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pickingFolder, setPickingFolder] = useState(false);
  const [launchers, setLaunchers] = useState<ExternalLaunchersStatus>({
    minecraftDetected: false,
    modrinthDetected: false,
    prismDetected: false,
  });

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setLanguage(initialLanguage === "en" ? "en" : "es");
    setShowWallpaper(initialShowWallpaper);
    setLaunchIntroOn(isLaunchIntroEnabled());
    setPerformanceMode(initialPerformanceMode);
    setRamMb(initialRamMb || recommendedRamMb || 4096);
    setDataDirDraft(customDataDir || currentDataDir);
    setFolderMsg(null);
    void detectExternalLaunchers()
      .then(setLaunchers)
      .catch(() => {});
  }, [
    open,
    initialLanguage,
    initialShowWallpaper,
    initialPerformanceMode,
    initialRamMb,
    recommendedRamMb,
    currentDataDir,
    customDataDir,
  ]);

  if (!open) return null;

  const isEn = language === "en";
  const safeMaxRam = Math.max(
    4096,
    systemRamTotalMb > 0
      ? Math.min(16384, Math.floor((systemRamTotalMb * 0.75) / 512) * 512)
      : 12288
  );
  const ramChips = [2048, 4096, 6144, 8192].filter((mb) => mb <= safeMaxRam);

  const hasJava21 = detectedJavas.some((j) => j.majorVersion === 21);
  const primaryJava = detectedJavas[0] ?? null;

  const detectedNames = [
    launchers.minecraftDetected ? ".minecraft" : null,
    launchers.modrinthDetected ? "Modrinth" : null,
    launchers.prismDetected ? "Prism Launcher" : null,
  ].filter(Boolean) as string[];

  const handlePickFolder = async () => {
    setPickingFolder(true);
    setFolderMsg(null);
    try {
      const picked = await pickDirectory(dataDirDraft.trim() || currentDataDir);
      if (picked) {
        setDataDirDraft(picked);
        setFolderMsg({
          ok: true,
          text: isEn ? "Folder updated." : "Carpeta actualizada.",
        });
      } else {
        setFolderMsg({
          ok: true,
          text: isEn
            ? "No folder selected. You can also type the path directly."
            : "No se eligió carpeta. También puedes escribir la ruta directamente.",
        });
      }
    } catch (err) {
      setFolderMsg({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : isEn
              ? "Folder picker unavailable. Type the path manually."
              : "Selector no disponible. Escribe la ruta manualmente.",
      });
    } finally {
      setPickingFolder(false);
    }
  };

  const handleOpenFolder = async () => {
    setFolderMsg(null);
    try {
      await openDirectory(dataDirDraft.trim() || currentDataDir);
    } catch (err) {
      setFolderMsg({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : isEn
              ? "Could not open folder."
              : "No se pudo abrir la carpeta.",
      });
    }
  };

  const handleFinish = () => {
    setLaunchIntroEnabled(launchIntroOn);
    onComplete({
      language,
      ramMb,
      customDataDir: dataDirDraft.trim() === currentDataDir ? "" : dataDirDraft.trim(),
      performanceMode,
      showWallpaper,
    });
  };

  const handleSkip = () => {
    setLaunchIntroEnabled(launchIntroOn);
    onSkip();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? "Initial setup" : "Configuración inicial"}
      className="fixed inset-0 z-[190] flex items-center justify-center bg-[#09090B]/88 p-4"
    >
      <div className="w-full max-w-lg rounded-[12px] border border-[#27272A] bg-[#111113] p-6 shadow-2xl">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/logos/nebula-logo.png"
              alt="Nebula Launcher"
              className="h-9 w-9 select-none object-contain"
              draggable={false}
            />
            <div>
              <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
                {isEn ? "Welcome to Nebula" : "Bienvenido a Nebula"}
              </h2>
              <p className="text-[11px] text-[#71717A]">
                {isEn ? `Step ${step} of 3` : `Paso ${step} de 3`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSkip}
            className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-2 py-1 text-[11px] text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            {isEn ? "Skip" : "Omitir"}
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Progreso minimalista */}
        <div className="mb-5 grid grid-cols-3 gap-1.5">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`h-1 rounded-full transition-colors ${
                step >= idx ? "bg-[#FAFAFA]" : "bg-[#27272A]"
              }`}
            />
          ))}
        </div>

        {step === 1 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-medium text-[#FAFAFA]">
              <Globe className="h-4 w-4 text-[#A1A1AA]" />
              <span>
                {isEn ? "Language & basic appearance" : "Idioma y apariencia básica"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {[
                { id: "es", label: "Español", sub: "Predeterminado" },
                { id: "en", label: "English", sub: "International" },
              ].map((opt) => {
                const active = language === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLanguage(opt.id)}
                    className={`flex cursor-pointer items-center justify-between rounded-[9px] border px-3.5 py-2.5 text-left transition-colors ${
                      active
                        ? "border-[#FAFAFA]/60 bg-[#18181B]"
                        : "border-[#1F1F23] bg-[#09090B] hover:border-[#27272A]"
                    }`}
                  >
                    <div>
                      <div className="text-sm font-medium text-[#FAFAFA]">{opt.label}</div>
                      <div className="text-[11px] text-[#71717A]">{opt.sub}</div>
                    </div>
                    {active && <Check className="h-4 w-4 text-[#FAFAFA]" />}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[#A1A1AA]">
                {isEn ? "Theme" : "Tema"}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowWallpaper(false)}
                  className={`cursor-pointer rounded-[8px] border px-3 py-2 text-xs font-medium transition-colors ${
                    !showWallpaper
                      ? "border-[#FAFAFA] bg-[#27272A] text-[#FAFAFA]"
                      : "border-[#1F1F23] bg-[#09090B] text-[#A1A1AA] hover:border-[#27272A]"
                  }`}
                >
                  {isEn ? "Obsidian" : "Obsidiana"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowWallpaper(true)}
                  className={`cursor-pointer rounded-[8px] border px-3 py-2 text-xs font-medium transition-colors ${
                    showWallpaper
                      ? "border-[#FAFAFA] bg-[#27272A] text-[#FAFAFA]"
                      : "border-[#1F1F23] bg-[#09090B] text-[#A1A1AA] hover:border-[#27272A]"
                  }`}
                >
                  {isEn ? "Image background" : "Fondo con imagen"}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <CompactSwitch
                checked={launchIntroOn}
                onClick={() => setLaunchIntroOn((v) => !v)}
                label={isEn ? "Startup animation" : "Animación de inicio"}
                description={
                  isEn
                    ? "Short logo reveal when opening the launcher."
                    : "Breve entrada del logo al abrir el launcher."
                }
              />
              <CompactSwitch
                checked={performanceMode}
                onClick={() => setPerformanceMode((v) => !v)}
                label={isEn ? "Performance mode" : "Modo rendimiento"}
                description={
                  isEn
                    ? "Reduces background effects for modest PCs."
                    : "Reduce efectos de fondo para equipos modestos."
                }
              />
            </div>

            <p className="text-[11px] text-[#71717A]">
              {isEn
                ? "You can change this later in Settings → Appearance & Game."
                : "Luego puedes cambiarlo en Ajustes → Apariencia y Juego."}
            </p>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-medium text-[#FAFAFA]">
              <MemoryStick className="h-4 w-4 text-[#A1A1AA]" />
              <span>{isEn ? "Memory & Java" : "RAM y Java"}</span>
            </div>

            <div className="rounded-[9px] border border-[#1F1F23] bg-[#09090B] p-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="tabular-nums font-display text-2xl font-semibold text-[#FAFAFA]">
                  {(ramMb / 1024).toFixed(1)} GB
                </span>
                <span className="text-[11px] text-[#A1A1AA]">
                  {isEn
                    ? `Recommended: ${(recommendedRamMb / 1024).toFixed(1)} GB`
                    : `Recomendado: ${(recommendedRamMb / 1024).toFixed(1)} GB`}
                </span>
              </div>

              <input
                type="range"
                min={2048}
                max={safeMaxRam}
                step={512}
                value={Math.min(Math.max(ramMb, 2048), safeMaxRam)}
                onChange={(e) => setRamMb(Number(e.target.value))}
                className="mt-3.5 w-full accent-[#FAFAFA]"
              />

              <div className="mt-3 flex flex-wrap gap-1.5">
                {ramChips.map((mb) => {
                  const active = ramMb === mb;
                  return (
                    <button
                      key={mb}
                      type="button"
                      onClick={() => setRamMb(mb)}
                      className={`tabular-nums cursor-pointer rounded-[6px] border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? "border-[#FAFAFA] bg-[#27272A] text-[#FAFAFA]"
                          : "border-[#1F1F23] bg-[#111113] text-[#A1A1AA] hover:border-[#27272A] hover:text-[#FAFAFA]"
                      }`}
                    >
                      {mb / 1024} GB
                    </button>
                  );
                })}
              </div>

              <p className="mt-2.5 text-[11px] leading-relaxed text-[#71717A]">
                {systemRamTotalMb > 0
                  ? isEn
                    ? `We detected ${(systemRamTotalMb / 1024).toFixed(0)} GB total. 4 GB works well for standard play; use 6–8 GB for heavy modpacks while leaving room for your system.`
                    : `Detectamos ${(systemRamTotalMb / 1024).toFixed(0)} GB en total. 4 GB suele bastar para jugar normal; usa 6–8 GB con muchos mods dejando margen al sistema.`
                  : isEn
                    ? "4 GB works well for standard play; use 6–8 GB for heavy modpacks."
                    : "4 GB suele bastar para jugar normal; usa 6–8 GB con muchos mods."}
              </p>
            </div>

            <div className="space-y-2 rounded-[9px] border border-[#1F1F23] bg-[#09090B] px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  {hasJava21 ? (
                    <CheckCircle2 className="h-4 w-4 text-[#FAFAFA]" />
                  ) : (
                    <Download className="h-4 w-4 text-[#A1A1AA]" />
                  )}
                  <div>
                    <div className="font-medium text-[#FAFAFA]">
                      {hasJava21
                        ? isEn
                          ? "Java 21 ready"
                          : "Java 21 listo"
                        : primaryJava
                          ? isEn
                            ? `Java ${primaryJava.majorVersion} found`
                            : `Java ${primaryJava.majorVersion} detectado`
                          : isEn
                            ? "Java not installed yet"
                            : "Falta instalar Java"}
                    </div>
                    <div className="text-[11px] text-[#71717A]">
                      {hasJava21
                        ? isEn
                          ? "Ready for modern Minecraft versions."
                          : "Listo para versiones recientes de Minecraft."
                        : isEn
                          ? "Recommended: Java 21 for modern versions."
                          : "Recomendado: Java 21 para versiones recientes."}
                    </div>
                  </div>
                </div>

                {!hasJava21 && onDownloadJava && (
                  <button
                    type="button"
                    disabled={javaDownloadingMajor !== null}
                    onClick={() => void onDownloadJava(21)}
                    className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium disabled:opacity-50"
                  >
                    {javaDownloadingMajor === 21 ? (
                      <RefreshCw className="h-3 w-3 animate-spin" />
                    ) : (
                      <Download className="h-3 w-3" />
                    )}
                    {javaDownloadingMajor === 21
                      ? isEn
                        ? "Installing..."
                        : "Instalando..."
                      : isEn
                        ? "Prepare Java 21"
                        : "Preparar Java 21"}
                  </button>
                )}
              </div>

              {javaDownloadingMajor === 21 && javaDownloadProgress && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                    <span>{javaDownloadProgress.message}</span>
                    <span className="tabular-nums">{Math.round(javaDownloadProgress.percent)}%</span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-[#27272A]">
                    <div
                      className="h-full rounded-full bg-[#FAFAFA] transition-all"
                      style={{
                        width: `${Math.max(4, Math.min(100, javaDownloadProgress.percent))}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {javaDownloadError && (
                <div className="text-[11px] text-[#FAFAFA]">{javaDownloadError}</div>
              )}
            </div>

            <p className="text-[11px] text-[#71717A]">
              {isEn
                ? "You can change this later in Settings → Performance & Java."
                : "Luego puedes cambiarlo en Ajustes → Rendimiento y Java."}
            </p>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-medium text-[#FAFAFA]">
              <Folder className="h-4 w-4 text-[#A1A1AA]" />
              <span>
                {isEn ? "Data & instances folder" : "Carpeta de datos e instancias"}
              </span>
            </div>

            <div className="space-y-2.5">
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={dataDirDraft}
                  onChange={(e) => {
                    setDataDirDraft(e.target.value);
                    setFolderMsg(null);
                  }}
                  placeholder={currentDataDir}
                  className="min-w-0 flex-1 rounded-[8px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                />
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    disabled={pickingFolder}
                    onClick={() => void handlePickFolder()}
                    className="obs-btn-secondary cursor-pointer px-3 py-2 text-[11px] font-medium disabled:opacity-50"
                  >
                    {pickingFolder
                      ? isEn
                        ? "Opening..."
                        : "Abriendo..."
                      : isEn
                        ? "Change folder"
                        : "Cambiar carpeta"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenFolder()}
                    className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1 px-3 py-2 text-[11px] font-medium"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    {isEn ? "Open" : "Abrir"}
                  </button>
                </div>
              </div>

              {folderMsg && (
                <div
                  className={`rounded-[7px] border px-3 py-1.5 text-[11px] ${
                    folderMsg.ok
                      ? "border-[#27272A] bg-[#18181B] text-[#A1A1AA]"
                      : "border-[#FAFAFA]/40 bg-[#18181B] text-[#FAFAFA]"
                  }`}
                >
                  {folderMsg.text}
                </div>
              )}

              <p className="text-[11px] leading-relaxed text-[#71717A]">
                {isEn
                  ? "Nebula keeps your instances isolated from your default .minecraft folder."
                  : "Nebula mantiene tus instancias aisladas sin tocar tu carpeta .minecraft original."}
              </p>

              {detectedNames.length > 0 ? (
                <div className="space-y-2 rounded-[8px] border border-[#27272A] bg-[#18181B] px-3 py-2.5 text-[11px] text-[#A1A1AA]">
                  <div>
                    <strong className="text-[#FAFAFA]">{appT(language, "onboarding.detectedPrefix")}</strong>{" "}
                    {detectedNames.join(", ")}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {onOpenImporter && (
                      <button
                        type="button"
                        onClick={() => {
                          setLaunchIntroEnabled(launchIntroOn);
                          onComplete({
                            language,
                            ramMb,
                            customDataDir: dataDirDraft.trim() === currentDataDir ? "" : dataDirDraft.trim(),
                            performanceMode,
                            showWallpaper,
                          });
                          onOpenImporter();
                        }}
                        className="obs-btn-primary cursor-pointer px-3 py-1 text-[11px] font-semibold"
                      >
                        {appT(language, "onboarding.importNow")}
                      </button>
                    )}
                    {onDeferImport && (
                      <button
                        type="button"
                        onClick={() => {
                          setLaunchIntroEnabled(launchIntroOn);
                          onDeferImport({
                            language,
                            ramMb,
                            customDataDir: dataDirDraft.trim() === currentDataDir ? "" : dataDirDraft.trim(),
                            performanceMode,
                            showWallpaper,
                          });
                        }}
                        className="obs-btn-secondary cursor-pointer px-3 py-1 text-[11px] font-medium"
                      >
                        {appT(language, "onboarding.importLater")}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#27272A] bg-[#18181B] px-3 py-2.5 text-[11px] text-[#A1A1AA]">
                  <span>{appT(language, "onboarding.noDetected")}</span>
                  <button
                    type="button"
                    onClick={() => void handlePickFolder()}
                    className="obs-btn-secondary cursor-pointer px-2.5 py-1 text-[11px] font-medium"
                  >
                    {appT(language, "onboarding.chooseManual")}
                  </button>
                </div>
              )}
            </div>

            <p className="text-[11px] text-[#71717A]">
              {isEn
                ? "You can change this later in Settings → Appearance & Game."
                : "Luego puedes cambiarlo en Ajustes → Apariencia y Juego."}
            </p>
          </div>
        )}

        <div className="mt-6 flex items-center justify-between gap-2 border-t border-[#1F1F23] pt-4">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3)}
              className="obs-btn-secondary cursor-pointer px-4 py-2 text-xs font-medium"
            >
              {isEn ? "Back" : "Atrás"}
            </button>
          ) : (
            <span />
          )}

          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3)}
              className="obs-btn-primary cursor-pointer px-5 py-2 text-xs font-semibold"
            >
              {isEn ? "Next" : "Siguiente"}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="obs-btn-primary cursor-pointer px-5 py-2 text-xs font-semibold"
            >
              {isEn ? "Finish" : "Empezar"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
