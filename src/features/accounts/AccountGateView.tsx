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
  Sparkles,
  Square,
  User,
  UserPlus,
  X,
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  isTauriRuntime,
  nebulaLogin,
  nebulaResendVerification,
  nebulaResetPassword,
  nebulaSignup,
  openExternalUrl,
  type StoredAccountMeta,
} from "../../lib/tauri";
import { LegalModal, type LegalTab } from "../../components/legal/LegalModal";
import { NebulaCanvasBackground } from "../../components/layout/NebulaCanvasBackground";
import { MINECRAFT_OFFICIAL_URL } from "../../data/changelog";

interface AccountGateViewProps {
  offlineUsername: string;
  onChangeOfflineUsername: (value: string) => void;
  savedNebulaAccount: StoredAccountMeta | null;
  performanceMode?: boolean;
  onEnterOffline: (username: string) => void;
  onEnterNebula: (account: StoredAccountMeta) => void;
}

export const AccountGateView: React.FC<AccountGateViewProps> = ({
  offlineUsername,
  onChangeOfflineUsername,
  savedNebulaAccount,
  performanceMode = false,
  onEnterOffline,
  onEnterNebula,
}) => {
  const [nebulaMode, setNebulaMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nebulaUsername, setNebulaUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [legalModal, setLegalModal] = useState<{ open: boolean; tab: LegalTab }>({
    open: false,
    tab: "terms",
  });
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [offlineError, setOfflineError] = useState<string | null>(null);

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
        setFeedback({ ok: false, text: res.message || "No se recibió la cuenta Nebula." });
      }
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleOfflineSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = offlineUsername.trim();
    if (!/^[A-Za-z0-9_]{1,16}$/.test(trimmed)) {
      setOfflineError("Usa de 1 a 16 caracteres ASCII, números o guión bajo (_).");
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
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#050611] text-slate-100">
      {/* Fondo autónomo exclusivo de la pantalla de acceso (Canvas animado o estático en Modo rendimiento) */}
      {performanceMode ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-55"
          style={{ backgroundImage: 'url("/wallpapers/nebula.jpg")' }}
        />
      ) : (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <NebulaCanvasBackground />
        </div>
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 50% 25%, rgba(99,102,241,0.12), rgba(5,6,17,0.72) 72%)",
        }}
      />
      <div aria-hidden="true" className="nebula-grain absolute inset-0" />

      {/* Barra superior mínima propia (arrastre + controles de ventana) */}
      <div
        data-tauri-drag-region
        className="relative z-20 flex h-11 shrink-0 items-center justify-end px-3"
      >
        <div className="flex items-center gap-0.5 border border-white/15 bg-[#0b0e20] p-0.5">
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="Minimizar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleToggleMaximize}
            aria-label="Maximizar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            <Square className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-300 transition hover:bg-rose-500/80 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="galaxy-scrollbar relative z-10 flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 pb-8 pt-2">
        <div className="w-full max-w-5xl space-y-6">
        {/* Encabezado de bienvenida con mayor jerarquía */}
        <div className="flex flex-col items-center text-center">
          <div className="relative mb-3">
            <div className="pointer-events-none absolute -inset-4 rounded-full bg-violet-500/25 blur-2xl" />
            <div className="relative flex h-16 w-16 items-center justify-center rounded-xl border border-violet-300/45 bg-gradient-to-br from-violet-500/30 via-fuchsia-500/20 to-indigo-600/25 shadow-[0_0_40px_rgba(139,92,246,0.45)]">
              <svg viewBox="0 0 24 24" className="nebula-star-spin h-9 w-9 text-violet-100" fill="currentColor">
                <path d="M12 2L14.6 9.4L22 12L14.6 14.6L12 22L9.4 14.6L2 12L9.4 9.4L12 2Z" />
              </svg>
            </div>
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.6)]">
            Bienvenido a Nebula Launcher
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-slate-300/90">
            Elige tu cuenta para empezar a jugar, gestionar tus instancias y sincronizar tu skin.
          </p>
        </div>

        {/* 3 Tarjetas de cuenta */}
        <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-3">
          {/* 1. Premium (Microsoft) — deshabilitada */}
          <section className="galaxy-glass flex flex-col justify-between rounded-3xl border-amber-400/20 p-6 opacity-80">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-400/25 bg-emerald-500/10">
                  <KeyRound className="h-6 w-6 text-emerald-300/80" />
                </div>
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-1 text-[10px] font-semibold text-amber-200">
                  <Lock className="h-3 w-3" />
                  Pendiente de aprobación
                </span>
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-white">Premium (Microsoft)</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Cuenta oficial con verificación de licencia de Minecraft (sujeta al EULA de Mojang) para jugar y entrar a servidores premium.
                </p>
              </div>
              <ul className="space-y-1.5 border-t border-white/10 pt-3 text-[11px] text-slate-400">
                <li className="flex items-center gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400/60" />
                  <span>OAuth 2.0 + PKCE en tu navegador</span>
                </li>
                <li className="flex items-center gap-2">
                  <Lock className="h-3.5 w-3.5 shrink-0 text-amber-300/70" />
                  <span>Tokens cifrados con Windows DPAPI</span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              disabled
              className="mt-6 w-full cursor-not-allowed rounded-xl border border-white/10 bg-white/5 py-2.5 text-xs font-semibold text-slate-400"
            >
              No disponible todavía
            </button>
          </section>

          {/* 2. Nebula Account (Supabase) — destacada */}
          <section className="galaxy-glass-strong flex flex-col rounded-3xl border-violet-400/50 p-6 shadow-[0_0_40px_rgba(139,92,246,0.28)]">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-300/45 bg-gradient-to-br from-violet-500/35 to-indigo-500/25 shadow-[0_0_20px_rgba(139,92,246,0.3)]">
                <Cloud className="h-6 w-6 text-violet-100" />
              </div>
              <span className="inline-flex items-center gap-1 rounded-full border border-violet-400/40 bg-violet-500/25 px-2.5 py-1 text-[10px] font-semibold text-violet-100">
                <Sparkles className="h-3 w-3" />
                Cloud · Skins
              </span>
            </div>

            <h2 className="text-lg font-bold text-white">Nebula Account</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-300/90">
              Perfil complementario opcional en la nube para cosméticos, sincronización de perfil, skins y funciones sociales (no sustituye una licencia oficial de Minecraft).
            </p>

            {savedNebulaAccount && (
              <button
                type="button"
                onClick={() => onEnterNebula(savedNebulaAccount)}
                className="mt-3 flex w-full cursor-pointer items-center justify-between rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-2 text-left text-xs text-emerald-100 transition hover:bg-emerald-500/25"
              >
                <span className="truncate font-semibold">
                  Continuar como {savedNebulaAccount.username}
                </span>
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-300" />
              </button>
            )}

            <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/30 p-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setNebulaMode("login");
                  setFeedback(null);
                }}
                className={`cursor-pointer rounded-lg py-1.5 font-medium transition ${
                  nebulaMode === "login"
                    ? "bg-violet-600/85 text-white"
                    : "text-slate-300 hover:text-white"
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
                className={`cursor-pointer rounded-lg py-1.5 font-medium transition ${
                  nebulaMode === "signup"
                    ? "bg-violet-600/85 text-white"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                Registrarse
              </button>
            </div>

            {feedback && (
              <div
                className={`mt-2.5 rounded-xl border px-3 py-2 text-[11px] ${
                  feedback.ok
                    ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-100"
                    : "border-rose-400/35 bg-rose-500/15 text-rose-100"
                }`}
              >
                {feedback.text}
              </div>
            )}

            <form onSubmit={(e) => void handleNebulaSubmit(e)} className="mt-3 space-y-2.5">
              {nebulaMode === "signup" && (
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={16}
                  value={nebulaUsername}
                  onChange={(e) => setNebulaUsername(e.target.value)}
                  placeholder="Username en el juego (3–16)"
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
                />
              )}
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="correo@ejemplo.com"
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
              />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Contraseña (mín. 6 caracteres)"
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
              />
              {nebulaMode === "signup" && (
                <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-white/10 bg-black/25 px-2.5 py-2 text-[11px] leading-snug text-slate-300">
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
                      className="cursor-pointer font-semibold text-violet-300 underline hover:text-violet-200"
                    >
                      Términos de Servicio y EULA
                    </button>{" "}
                    y la{" "}
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.preventDefault();
                        setLegalModal({ open: true, tab: "privacy" });
                      }}
                      className="cursor-pointer font-semibold text-violet-300 underline hover:text-violet-200"
                    >
                      Política de Privacidad
                    </button>
                    .
                  </span>
                </label>
              )}
              <button
                type="submit"
                disabled={busy || (nebulaMode === "signup" && !acceptedTerms)}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 py-2.5 text-xs font-semibold text-white shadow-lg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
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
                      ? "Crear Nebula Account"
                      : "Entrar con Nebula Account"}
                </span>
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] text-slate-300/85">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    if (!email.trim()) {
                      setFeedback({
                        ok: false,
                        text: "Escribe tu correo arriba para enviar el enlace de recuperación.",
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
                  className="cursor-pointer underline decoration-white/25 transition hover:text-violet-200 disabled:opacity-50"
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
                        text: "Escribe tu correo arriba para reenviar la verificación.",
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
                  className="cursor-pointer underline decoration-white/25 transition hover:text-violet-200 disabled:opacity-50"
                >
                  Reenviar verificación
                </button>
              </div>
            </form>
          </section>

          {/* 3. Modo local (solo pruebas / offline bloqueado en release sin licencia) */}
          <section className="galaxy-glass flex flex-col justify-between rounded-3xl border-sky-400/20 p-6">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-sky-400/35 bg-sky-500/15">
                  <User className="h-6 w-6 text-sky-300" />
                </div>
                <span className="rounded-full border border-sky-400/30 bg-sky-500/15 px-2.5 py-1 text-[10px] font-semibold text-sky-200">
                  Local · Pruebas
                </span>
              </div>
              <div>
                <h2 className="text-lg font-bold text-white">Modo local</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Perfil local solo para pruebas y desarrollo; en builds oficiales se requiere una licencia oficial de Minecraft (cuenta Microsoft).
                </p>
              </div>
              <ul className="space-y-1.5 border-t border-white/10 pt-3 text-[11px] text-slate-400">
                <li className="flex items-center gap-2">
                  <User className="h-3.5 w-3.5 shrink-0 text-sky-300/80" />
                  <span>Elige un username de 1–16 caracteres</span>
                </li>
                <li className="flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-300/80" />
                  <span>Bloqueado en release sin licencia verificada</span>
                </li>
              </ul>
            </div>

            <form onSubmit={handleOfflineSubmit} className="mt-5 space-y-2.5">
              <input
                type="text"
                maxLength={16}
                value={offlineUsername}
                onChange={(e) => {
                  onChangeOfflineUsername(e.target.value);
                  setOfflineError(null);
                }}
                placeholder="Username offline"
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
              {offlineError && (
                <div className="rounded-lg border border-rose-400/35 bg-rose-500/15 px-2.5 py-1.5 text-[11px] text-rose-100">
                  {offlineError}
                </div>
              )}
              <button
                type="submit"
                className="w-full cursor-pointer rounded-xl border border-sky-400/35 bg-sky-500/20 py-2.5 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/30"
              >
                Entrar en modo local
              </button>
            </form>
          </section>
        </div>

        {/* Aviso legal al pie */}
        <footer className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-[11px] text-slate-400/85">
          <span>No es un producto oficial de Minecraft. No está aprobado ni asociado con Mojang ni Microsoft.</span>
          <span className="text-slate-600">·</span>
          <button
            type="button"
            onClick={() => void openExternalUrl(MINECRAFT_OFFICIAL_URL)}
            className="inline-flex cursor-pointer items-center gap-0.5 text-slate-300 underline decoration-white/30 transition hover:text-white"
          >
            minecraft.net
            <ExternalLink className="h-3 w-3" />
          </button>
          <span className="text-slate-600">·</span>
          <button
            type="button"
            onClick={() => setLegalModal({ open: true, tab: "terms" })}
            className="cursor-pointer text-slate-300 underline decoration-white/30 transition hover:text-white"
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
