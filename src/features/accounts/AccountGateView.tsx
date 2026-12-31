import React, { useState } from "react";
import {
  Cloud,
  ExternalLink,
  KeyRound,
  Lock,
  LogIn,
  Minus,
  RefreshCw,
  ShieldCheck,
  Square,
  User,
  UserPlus,
  WifiOff,
  X,
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  cancelMicrosoftLogin,
  isTauriRuntime,
  nebulaLogin,
  nebulaResendVerification,
  nebulaResetPassword,
  nebulaSignup,
  nebulaVerifyOtp,
  openExternalUrl,
  selectActiveAccount,
  startMicrosoftLogin,
  type AccountsSnapshot,
  type AuthProgressEvent,
  type StoredAccountMeta,
} from "../../lib/tauri";
import { LegalModal, type LegalTab } from "../../components/legal/LegalModal";
import { MINECRAFT_OFFICIAL_URL } from "../../data/changelog";

interface AccountGateViewProps {
  offlineUsername: string;
  onChangeOfflineUsername: (value: string) => void;
  savedMicrosoftAccount?: StoredAccountMeta | null;
  savedNebulaAccount: StoredAccountMeta | null;
  authProgress?: AuthProgressEvent | null;
  platform?: string;
  performanceMode?: boolean;
  offlineUnlocked?: boolean;
  onEnterMicrosoft: (accounts: AccountsSnapshot, offline: boolean) => Promise<void>;
  onEnterOffline: (username: string) => void;
  onEnterNebula: (account: StoredAccountMeta) => void;
}

export const AccountGateView: React.FC<AccountGateViewProps> = ({
  offlineUsername,
  onChangeOfflineUsername,
  savedMicrosoftAccount = null,
  savedNebulaAccount,
  authProgress = null,
  platform = "",
  offlineUnlocked = false,
  onEnterMicrosoft,
  onEnterOffline,
  onEnterNebula,
}) => {
  const [nebulaMode, setNebulaMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nebulaUsername, setNebulaUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [msBusy, setMsBusy] = useState(false);
  const [msError, setMsError] = useState<string | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [legalModal, setLegalModal] = useState<{ open: boolean; tab: LegalTab }>({
    open: false,
    tab: "terms",
  });
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [guestName, setGuestName] = useState("");
  const [offlineError, setOfflineError] = useState<string | null>(null);
  const [otpOpen, setOtpOpen] = useState(false);
  const [otpCode, setOtpCode] = useState("");

  const handleMicrosoftLogin = async (saved?: StoredAccountMeta, offline = false) => {
    setMsBusy(true);
    setMsError(null);
    try {
      const snapshot = saved ? await selectActiveAccount(saved.id) : await startMicrosoftLogin();
      const active =
        snapshot.accounts.find((a) => a.id === snapshot.activeAccountId) ?? null;
      if (!active || active.accountType !== "microsoft" || active.needsReauth || !active.ownsMinecraft) {
        throw new Error("Vuelve a iniciar sesión con una cuenta que tenga Minecraft Java.");
      }
      await onEnterMicrosoft(snapshot, offline);
    } catch (err) {
      setMsError(err instanceof Error ? err.message : String(err));
    } finally {
      setMsBusy(false);
    }
  };

  const handleCancelMicrosoftLogin = async () => {
    try {
      await cancelMicrosoftLogin();
    } finally {
      setMsBusy(false);
    }
  };

  const handleNebulaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (nebulaMode === "signup" && !acceptedTerms) {
      setFeedback({
        ok: false,
        text: "Debes aceptar los Términos de Servicio y la Política de Privacidad para crear una cuenta.",
      });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res =
        nebulaMode === "signup"
          ? await nebulaSignup(email, password, nebulaUsername)
          : await nebulaLogin(email, password);
      if (res.needsEmailConfirmation) {
        setFeedback({ ok: true, text: res.message });
        setNebulaMode("login");
        return;
      }
      if (res.account) {
        onEnterNebula(res.account);
      } else {
        setFeedback({ ok: false, text: res.message || "No se pudo iniciar sesión." });
      }
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleOfflineSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = offlineUnlocked ? offlineUsername.trim() : guestName.trim() || "Invitado";
    if (!/^[A-Za-z0-9_]{1,16}$/.test(trimmed)) {
      setOfflineError("Usa de 1 a 16 letras, números o guión bajo (_).");
      return;
    }
    setOfflineError(null);
    onEnterOffline(trimmed);
  };

  const handleMinimize = () => {
    if (isTauriRuntime()) void getCurrentWindow().minimize();
  };

  const handleToggleMaximize = () => {
    if (isTauriRuntime()) void getCurrentWindow().toggleMaximize();
  };

  const handleClose = () => {
    if (isTauriRuntime()) void getCurrentWindow().close();
  };

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#09090B] text-[#FAFAFA]">
      {/* Barra superior mínima */}
      <div
        data-tauri-drag-region
        className="relative z-20 flex h-11 shrink-0 items-center justify-end px-3"
      >
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="Minimizar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleToggleMaximize}
            aria-label="Maximizar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <Square className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[#71717A] transition-colors hover:bg-[#27272A] hover:text-[#FAFAFA]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="galaxy-scrollbar relative z-10 flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 pb-8 pt-2">
        <div className="w-full max-w-5xl space-y-6">
          {/* Encabezado */}
          <div className="flex flex-col items-center text-center">
            <img
              src="/logos/nebula-logo.png"
              alt="Nebula Launcher"
              className="mb-3 h-14 w-14 select-none object-contain"
              draggable={false}
            />
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#FAFAFA]">
              Nebula Launcher
            </h1>
            <p className="mt-1 max-w-md text-sm text-[#A1A1AA]">
              Elige cómo quieres entrar.
            </p>
          </div>

          {/* 3 Tarjetas */}
          <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-3">
            {/* 1. Microsoft */}
            <section className="flex flex-col justify-between rounded-[10px] border border-[#27272A] bg-[#111113] p-5">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex h-10 w-10 items-center justify-center rounded-[8px] border border-[#27272A] bg-[#18181B]">
                    <KeyRound className="h-5 w-5 text-[#FAFAFA]" />
                  </div>
                  <span className="rounded-[6px] border border-[#27272A] bg-[#18181B] px-2 py-0.5 text-[10px] font-medium text-[#FAFAFA]">
                    Premium
                  </span>
                </div>
                <div>
                  <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
                    Microsoft
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">
                    Inicia sesión con tu cuenta Microsoft con Minecraft Java Edition para jugar.
                  </p>
                </div>
                <ul className="space-y-1.5 border-t border-[#1F1F23] pt-3 text-[11px] text-[#71717A]">
                  <li className="flex items-center gap-2">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    <span>Inicio de sesión seguro en tu navegador</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    <span>Sesión cifrada localmente</span>
                  </li>
                </ul>

                {msBusy && authProgress && (
                  <div className="rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-[11px] text-[#A1A1AA]">
                    {authProgress.message}
                  </div>
                )}

                {msError && (
                  <div className="rounded-[7px] border border-[#FAFAFA]/40 bg-[#18181B] px-3 py-2 text-[11px] text-[#FAFAFA]">
                    {msError}
                  </div>
                )}

                {platform === "linux" && (
                  <p className="text-[10px] leading-snug text-[#71717A]">
                    En Linux se necesita Secret Service desbloqueado para guardar la sesión.
                  </p>
                )}
              </div>

              <div className="mt-5 space-y-2.5">
                {savedMicrosoftAccount && (
                  <button
                    type="button"
                    disabled={msBusy}
                    onClick={() => void handleMicrosoftLogin(savedMicrosoftAccount)}
                    className="obs-btn-secondary flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className="truncate">
                      Continuar como {savedMicrosoftAccount.username}
                    </span>
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#FAFAFA]" />
                  </button>
                )}

                {savedMicrosoftAccount && offlineUnlocked && (
                  <button
                    type="button"
                    disabled={msBusy}
                    onClick={() => void handleMicrosoftLogin(savedMicrosoftAccount, true)}
                    className="obs-btn-secondary flex w-full cursor-pointer items-center justify-center gap-2 px-3 py-2 text-xs font-medium disabled:opacity-50"
                  >
                    <WifiOff className="h-3.5 w-3.5" />
                    Jugar sin conexión
                  </button>
                )}
                {msBusy ? (
                  <button
                    type="button"
                    onClick={() => void handleCancelMicrosoftLogin()}
                    className="obs-btn-secondary inline-flex w-full cursor-pointer items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium hover:border-[#FAFAFA]/60"
                  >
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>Cancelar</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleMicrosoftLogin()}
                    className="obs-btn-primary inline-flex w-full cursor-pointer items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    <span>Iniciar sesión con Microsoft</span>
                  </button>
                )}
              </div>
            </section>

            {/* 2. Nebula Account */}
            <section className="flex flex-col rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5">
              <div className="mb-3 flex items-start justify-between gap-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-[8px] border border-[#27272A] bg-[#18181B]">
                  <Cloud className="h-5 w-5 text-[#A1A1AA]" />
                </div>
                <span className="rounded-[6px] border border-[#27272A] bg-[#18181B] px-2 py-0.5 text-[10px] font-medium text-[#A1A1AA]">
                  Opcional
                </span>
              </div>

              <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
                Nebula Account
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">
                Perfil complementario para skins, amigos y sincronización. No sustituye una licencia oficial de Minecraft.
              </p>

              {savedNebulaAccount && (
                <div className="mt-3 space-y-1.5">
                  <button
                    type="button"
                    onClick={() => onEnterNebula(savedNebulaAccount)}
                    className="obs-btn-secondary flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-xs font-medium"
                  >
                    <span className="truncate">Continuar como {savedNebulaAccount.username}</span>
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#FAFAFA]" />
                  </button>
                  {savedNebulaAccount.linkedMcVerified && savedNebulaAccount.linkedMcUsername && (
                    <div className="flex items-center gap-1.5 px-1 text-[11px] text-[#A1A1AA]">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#22C55E]" />
                      <span className="truncate">
                        Vinculada con {savedNebulaAccount.linkedMcUsername}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="mt-3 grid grid-cols-2 gap-0.5 rounded-[7px] border border-[#27272A] bg-[#09090B] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setNebulaMode("login");
                    setFeedback(null);
                  }}
                  className={`cursor-pointer rounded-[5px] py-1.5 font-medium transition-colors ${
                    nebulaMode === "login"
                      ? "bg-[#27272A] text-[#FAFAFA]"
                      : "text-[#71717A] hover:text-[#FAFAFA]"
                  }`}
                >
                  Iniciar sesión
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNebulaMode("signup");
                    setFeedback(null);
                  }}
                  className={`cursor-pointer rounded-[5px] py-1.5 font-medium transition-colors ${
                    nebulaMode === "signup"
                      ? "bg-[#27272A] text-[#FAFAFA]"
                      : "text-[#71717A] hover:text-[#FAFAFA]"
                  }`}
                >
                  Registrarse
                </button>
              </div>

              {feedback && (
                <div
                  className={`mt-2.5 rounded-[7px] border px-3 py-2 text-[11px] ${
                    feedback.ok
                      ? "border-[#27272A] bg-[#18181B] text-[#FAFAFA]"
                      : "border-[#FAFAFA]/40 bg-[#18181B] text-[#FAFAFA]"
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <form onSubmit={(e) => void handleNebulaSubmit(e)} className="mt-3 flex flex-1 flex-col gap-2.5">
                {nebulaMode === "signup" && (
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={16}
                    value={nebulaUsername}
                    onChange={(e) => setNebulaUsername(e.target.value)}
                    placeholder="Nombre de usuario (3–16)"
                    className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                  />
                )}
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="correo@ejemplo.com"
                  className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Contraseña (mín. 6 caracteres)"
                  className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                />
                {nebulaMode === "signup" && (
                  <label className="flex cursor-pointer items-start gap-2 rounded-[7px] border border-[#1F1F23] bg-[#09090B] px-2.5 py-2 text-[11px] leading-snug text-[#A1A1AA]">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => {
                        setAcceptedTerms(e.target.checked);
                        if (e.target.checked && feedback && !feedback.ok) {
                          setFeedback(null);
                        }
                      }}
                      className="galaxy-checkbox mt-0.5"
                    />
                    <span>
                      Acepto los{" "}
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.preventDefault();
                          setLegalModal({ open: true, tab: "terms" });
                        }}
                        className="cursor-pointer text-[#FAFAFA] underline decoration-[#71717A] hover:decoration-[#FAFAFA]"
                      >
                        Términos y EULA
                      </button>{" "}
                      y la{" "}
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.preventDefault();
                          setLegalModal({ open: true, tab: "privacy" });
                        }}
                        className="cursor-pointer text-[#FAFAFA] underline decoration-[#71717A] hover:decoration-[#FAFAFA]"
                      >
                        Política de Privacidad
                      </button>
                      .
                    </span>
                  </label>
                )}
                <div className="mt-auto space-y-2 pt-2">
                <button
                  type="submit"
                  disabled={busy || (nebulaMode === "signup" && !acceptedTerms)}
                  className="obs-btn-secondary inline-flex w-full cursor-pointer items-center justify-center gap-1.5 py-2.5 text-xs font-medium disabled:cursor-not-allowed"
                >
                  {busy ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : nebulaMode === "signup" ? (
                    <UserPlus className="h-3.5 w-3.5" />
                  ) : (
                    <LogIn className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {busy
                      ? "Conectando..."
                      : nebulaMode === "signup"
                        ? "Crear cuenta"
                        : "Entrar"}
                  </span>
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#71717A]">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (!email.trim()) {
                        setFeedback({
                          ok: false,
                          text: "Escribe tu correo para enviarte el enlace.",
                        });
                        return;
                      }
                      setBusy(true);
                      setFeedback(null);
                      try {
                        const msg = await nebulaResetPassword(email);
                        setFeedback({ ok: true, text: msg });
                      } catch (err) {
                        setFeedback({
                          ok: false,
                          text: err instanceof Error ? err.message : String(err),
                        });
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="cursor-pointer underline decoration-[#27272A] hover:text-[#FAFAFA] disabled:opacity-50"
                  >
                    ¿Olvidaste tu contraseña?
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (!email.trim()) {
                        setFeedback({
                          ok: false,
                          text: "Escribe tu correo para reenviar la verificación.",
                        });
                        return;
                      }
                      setBusy(true);
                      setFeedback(null);
                      try {
                        const msg = await nebulaResendVerification(email);
                        setFeedback({ ok: true, text: msg });
                      } catch (err) {
                        setFeedback({
                          ok: false,
                          text: err instanceof Error ? err.message : String(err),
                        });
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="cursor-pointer underline decoration-[#27272A] hover:text-[#FAFAFA] disabled:opacity-50"
                  >
                    Reenviar verificación
                  </button>
                  <button
                    type="button"
                    onClick={() => setOtpOpen((v) => !v)}
                    className="cursor-pointer underline decoration-[#27272A] hover:text-[#FAFAFA]"
                  >
                    ¿Tienes un código?
                  </button>
                </div>
                {otpOpen && (
                  <div className="flex gap-1.5 pt-1">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="Código de 6 dígitos"
                      aria-label="Código de 6 dígitos"
                      className="min-w-0 flex-1 rounded-[7px] border border-[#27272A] bg-[#18181B] px-2.5 py-1.5 text-center font-mono text-xs tracking-widest text-[#FAFAFA] focus:border-[#FAFAFA]/40 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy || otpCode.length !== 6}
                      onClick={async () => {
                        if (!email.trim()) {
                          setFeedback({ ok: false, text: "Escribe tu correo primero." });
                          return;
                        }
                        setBusy(true);
                        setFeedback(null);
                        try {
                          const msg = await nebulaVerifyOtp(email, otpCode);
                          setFeedback({ ok: true, text: msg });
                          setOtpCode("");
                          setOtpOpen(false);
                        } catch (err) {
                          setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="obs-btn-secondary shrink-0 cursor-pointer px-3 py-1.5 text-[11px] font-medium disabled:opacity-50"
                    >
                      Verificar
                    </button>
                  </div>
                )}
                </div>
              </form>
            </section>

            {/* 3. Modo local */}
            <section className="flex flex-col justify-between rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex h-10 w-10 items-center justify-center rounded-[8px] border border-[#27272A] bg-[#18181B]">
                    <User className="h-5 w-5 text-[#A1A1AA]" />
                  </div>
                  <span className="rounded-[6px] border border-[#27272A] bg-[#18181B] px-2 py-0.5 text-[10px] font-medium text-[#A1A1AA]">
                    {offlineUnlocked ? "Sin conexión" : "No premium"}
                  </span>
                </div>
                <div>
                  <h2 className="font-display text-base font-semibold text-[#FAFAFA]">{offlineUnlocked ? "Modo local" : "Perfil de invitado"}</h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">
                    {offlineUnlocked
                      ? "Usa un nombre local en instancias ya descargadas. Tendrás un inventario distinto al de tu cuenta Microsoft."
                      : "Crea instancias y organiza tus mods sin iniciar sesión. El apodo solo se usa en Nebula."}
                  </p>
                </div>
                <ul className="space-y-1.5 border-t border-[#1F1F23] pt-3 text-[11px] text-[#71717A]">
                  <li className="flex items-center gap-2">
                    <User className="h-3.5 w-3.5 shrink-0" />
                    <span>{offlineUnlocked ? "Nombre de 1 a 16 caracteres" : "Sin registro · Apodo opcional"}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    {offlineUnlocked ? (
                      <><WifiOff className="h-3.5 w-3.5 shrink-0" /> Solo para un jugador</>
                    ) : (
                      <><Lock className="h-3.5 w-3.5 shrink-0" /> Para jugar necesitas una licencia de Java Edition</>
                    )}
                  </li>
                </ul>
              </div>

              <form onSubmit={handleOfflineSubmit} className="mt-5 space-y-2.5">
                <input
                  type="text"
                  maxLength={16}
                  value={offlineUnlocked ? offlineUsername : guestName}
                  onChange={(e) => {
                    if (offlineUnlocked) onChangeOfflineUsername(e.target.value);
                    else setGuestName(e.target.value);
                    setOfflineError(null);
                  }}
                  aria-label={offlineUnlocked ? "Nombre local" : "Apodo de invitado"}
                  placeholder={offlineUnlocked ? "Nombre local" : "Apodo (opcional)"}
                  className="w-full rounded-[7px] border border-[#27272A] bg-[#18181B] px-3 py-2 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
                />
                {offlineError && (
                  <div className="rounded-[7px] border border-[#FAFAFA]/40 bg-[#18181B] px-2.5 py-1.5 text-[11px] text-[#FAFAFA]">
                    {offlineError}
                  </div>
                )}
                <button
                  type="submit"
                  className="obs-btn-secondary w-full cursor-pointer py-2.5 text-xs font-medium"
                >
                  {offlineUnlocked ? "Entrar en modo local" : "Entrar como invitado"}
                </button>
              </form>
            </section>
          </div>

          {/* Aviso legal al pie */}
          <footer className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-[11px] text-[#71717A]">
            <span>No es un producto oficial de Minecraft. No está aprobado ni asociado con Mojang ni Microsoft.</span>
            <span>·</span>
            <button
              type="button"
              onClick={() => void openExternalUrl(MINECRAFT_OFFICIAL_URL)}
              className="inline-flex cursor-pointer items-center gap-0.5 text-[#A1A1AA] underline decoration-[#27272A] transition-colors hover:text-[#FAFAFA]"
            >
              minecraft.net
              <ExternalLink className="h-3 w-3" />
            </button>
            <span>·</span>
            <button
              type="button"
              onClick={() => setLegalModal({ open: true, tab: "terms" })}
              className="cursor-pointer text-[#A1A1AA] underline decoration-[#27272A] transition-colors hover:text-[#FAFAFA]"
            >
              Términos y Privacidad
            </button>
          </footer>
        </div>

        <LegalModal
          open={legalModal.open}
          tab={legalModal.tab}
          onChangeTab={(tab) => setLegalModal((prev) => ({ ...prev, tab }))}
          onClose={() => setLegalModal((prev) => ({ ...prev, open: false }))}
        />
      </div>
    </div>
  );
};
