import React, { useEffect, useState } from "react";
import { Check, Folder, Globe, MemoryStick, X } from "lucide-react";
import {
  detectExternalLaunchers,
  type ExternalLaunchersStatus,
} from "../../lib/tauri";

interface OnboardingModalProps {
  open: boolean;
  initialLanguage: string;
  initialRamMb: number;
  recommendedRamMb: number;
  systemRamTotalMb: number;
  currentDataDir: string;
  customDataDir: string;
  onSkip: () => void;
  onComplete: (values: {
    language: string;
    ramMb: number;
    customDataDir: string;
  }) => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  open,
  initialLanguage,
  initialRamMb,
  recommendedRamMb,
  systemRamTotalMb,
  currentDataDir,
  customDataDir,
  onSkip,
  onComplete,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [language, setLanguage] = useState(initialLanguage === "en" ? "en" : "es");
  const [ramMb, setRamMb] = useState(initialRamMb || recommendedRamMb || 4096);
  const [dataDirDraft, setDataDirDraft] = useState(customDataDir || currentDataDir);
  const [launchers, setLaunchers] = useState<ExternalLaunchersStatus>({
    minecraftDetected: false,
    modrinthDetected: false,
    prismDetected: false,
  });

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setLanguage(initialLanguage === "en" ? "en" : "es");
    setRamMb(initialRamMb || recommendedRamMb || 4096);
    setDataDirDraft(customDataDir || currentDataDir);
    void detectExternalLaunchers()
      .then(setLaunchers)
      .catch(() => {});
  }, [open, initialLanguage, initialRamMb, recommendedRamMb, currentDataDir, customDataDir]);

  if (!open) return null;

  const isEn = language === "en";
  const safeMaxRam = Math.max(
    4096,
    systemRamTotalMb > 0 ? Math.min(16384, Math.floor((systemRamTotalMb * 0.75) / 512) * 512) : 12288
  );
  const detectedNames = [
    launchers.minecraftDetected ? ".minecraft" : null,
    launchers.modrinthDetected ? "Modrinth" : null,
    launchers.prismDetected ? "Prism Launcher" : null,
  ].filter(Boolean) as string[];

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
            onClick={onSkip}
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
              <span>{isEn ? "Choose your language" : "Elige tu idioma"}</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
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
                    className={`flex cursor-pointer items-center justify-between rounded-[9px] border p-3.5 text-left transition-colors ${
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
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-medium text-[#FAFAFA]">
              <MemoryStick className="h-4 w-4 text-[#A1A1AA]" />
              <span>{isEn ? "Recommended memory" : "Memoria RAM recomendada"}</span>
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
                className="mt-4 w-full accent-[#FAFAFA]"
              />
              <p className="mt-2 text-[11px] leading-relaxed text-[#71717A]">
                {systemRamTotalMb > 0
                  ? isEn
                    ? `System memory: ${(systemRamTotalMb / 1024).toFixed(1)} GB. Leaves room for your OS.`
                    : `RAM total detectada: ${(systemRamTotalMb / 1024).toFixed(1)} GB. Deja margen para el sistema.`
                  : isEn
                    ? "You can adjust this anytime in Settings."
                    : "Puedes ajustarla en cualquier momento desde Ajustes."}
              </p>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-medium text-[#FAFAFA]">
              <Folder className="h-4 w-4 text-[#A1A1AA]" />
              <span>{isEn ? "Data & instances folder" : "Carpeta de datos e instancias"}</span>
            </div>
            <div className="space-y-2.5">
              <input
                type="text"
                value={dataDirDraft}
                onChange={(e) => setDataDirDraft(e.target.value)}
                placeholder={currentDataDir}
                className="w-full rounded-[8px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
              />
              <p className="text-[11px] leading-relaxed text-[#71717A]">
                {isEn
                  ? "Nebula keeps your instances isolated from your default .minecraft folder."
                  : "Nebula mantiene tus instancias aisladas sin tocar tu carpeta .minecraft original."}
              </p>
              {detectedNames.length > 0 && (
                <div className="rounded-[8px] border border-[#27272A] bg-[#18181B] px-3 py-2.5 text-[11px] text-[#A1A1AA]">
                  {isEn
                    ? `Detected on this PC: ${detectedNames.join(", ")}. World and mod import will arrive soon without modifying those folders.`
                    : `Detectado en este equipo: ${detectedNames.join(", ")}. Pronto podrás importar sus mundos y mods sin modificar esas carpetas.`}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="mt-6 flex items-center justify-between gap-2 border-t border-[#1F1F23] pt-4">
          <button
            type="button"
            onClick={() => (step > 1 ? setStep((s) => (s - 1) as 1 | 2 | 3) : onSkip())}
            className="obs-btn-secondary cursor-pointer px-4 py-2 text-xs font-medium"
          >
            {step > 1 ? (isEn ? "Back" : "Atrás") : isEn ? "Skip" : "Omitir"}
          </button>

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
              onClick={() =>
                onComplete({
                  language,
                  ramMb,
                  customDataDir: dataDirDraft.trim() === currentDataDir ? "" : dataDirDraft.trim(),
                })
              }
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
