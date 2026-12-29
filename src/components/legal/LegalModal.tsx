import React, { useEffect } from "react";
import { ExternalLink, FileText, ShieldCheck, X } from "lucide-react";
import { GITHUB_ISSUES_URL, MINECRAFT_EULA_URL, MINECRAFT_OFFICIAL_URL } from "../../data/changelog";
import { openExternalUrl } from "../../lib/tauri";

export type LegalTab = "terms" | "privacy";

interface LegalModalProps {
  open: boolean;
  tab: LegalTab;
  onChangeTab: (tab: LegalTab) => void;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({
  open,
  tab,
  onChangeTab,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04050d]/84 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={tab === "terms" ? "Términos de Servicio" : "Política de Privacidad"}
    >
      <div
        className="galaxy-glass-strong flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/15 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2">
            {tab === "terms" ? (
              <FileText className="h-4 w-4 text-violet-300" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-emerald-300" />
            )}
            <h2 className="text-base font-bold text-white">
              {tab === "terms" ? "Términos de Servicio" : "Política de Privacidad"}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-white/10 bg-black/35 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => onChangeTab("terms")}
                className={`cursor-pointer rounded-lg px-3 py-1 font-medium transition ${
                  tab === "terms"
                    ? "bg-violet-600/85 text-white"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                Términos
              </button>
              <button
                type="button"
                onClick={() => onChangeTab("privacy")}
                className={`cursor-pointer rounded-lg px-3 py-1 font-medium transition ${
                  tab === "privacy"
                    ? "bg-emerald-600/80 text-white"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                Privacidad
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="galaxy-scrollbar space-y-4 overflow-y-auto px-5 py-4 text-xs leading-relaxed text-slate-200/90">
          {tab === "terms" ? (
            <>
              <p className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-amber-100">
                Nebula Launcher es un proyecto independiente y{" "}
                <strong>no está afiliado, respaldado ni asociado con Mojang Studios ni Microsoft Corporation</strong>.
                Minecraft es marca registrada de Mojang Studios. Para jugar de forma oficial, compra el juego en{" "}
                <button
                  type="button"
                  onClick={() => void openExternalUrl(MINECRAFT_OFFICIAL_URL)}
                  className="inline-flex cursor-pointer items-center gap-0.5 font-semibold text-amber-200 underline decoration-amber-300/60 hover:text-white"
                >
                  minecraft.net
                  <ExternalLink className="h-3 w-3" />
                </button>
                .
              </p>

              <div className="space-y-2">
                <h3 className="text-sm font-bold text-white">1. Licencia oficial de Minecraft, EULA y tipos de cuenta</h3>
                <ul className="list-disc space-y-1 pl-5 text-slate-300">
                  <li>
                    Jugar a Minecraft requiere una <strong>licencia oficial de Minecraft</strong> vinculada a una cuenta Microsoft y cumplir el{" "}
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(MINECRAFT_EULA_URL)}
                      className="inline-flex cursor-pointer items-center gap-0.5 font-medium text-violet-300 underline hover:text-violet-200"
                    >
                      Acuerdo de Licencia de Usuario Final (EULA)
                      <ExternalLink className="h-3 w-3" />
                    </button>{" "}
                    de Mojang Studios. En compilaciones <strong>release</strong>, el modo offline queda bloqueado hasta verificar esa licencia.
                  </li>
                  <li>
                    <strong>Nebula Account</strong> es un perfil complementario opcional en la nube para cosméticos, sincronización de perfil, skins y funciones sociales mediante Supabase. No sustituye una licencia oficial de Minecraft ni otorga acceso a servidores oficiales o premium por sí sola.
                  </li>
                </ul>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-bold text-white">2. Uso aceptable</h3>
                <ul className="list-disc space-y-1 pl-5 text-slate-300">
                  <li>
                    No uses Nebula Launcher para suplantar cuentas, abusar de servicios externos (Supabase, Modrinth, GitHub, <code>bytebin.lucko.me</code> o <code>catbox.moe</code>) ni distribuir archivos maliciosos o skins ofensivas.
                  </li>
                  <li>
                    Las cuentas de Nebula Account que infrinjan estas normas o realicen uso abusivo de almacenamiento pueden ser suspendidas o eliminadas.
                  </li>
                </ul>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-bold text-white">3. Garantías y copias de seguridad</h3>
                <p className="text-slate-300">
                  El software se ofrece &ldquo;tal cual&rdquo;, sin garantías. Eres responsable de respaldar tus mundos y configuraciones antes de instalar mods o cambiar versiones. Puedes reportar errores en{" "}
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(GITHUB_ISSUES_URL)}
                    className="inline-flex cursor-pointer items-center gap-0.5 font-medium text-violet-300 underline hover:text-violet-200"
                  >
                    GitHub Issues
                    <ExternalLink className="h-3 w-3" />
                  </button>
                  .
                </p>
              </div>
            </>
          ) : (
            <>
              <p className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 p-3 text-emerald-100">
                <strong>Telemetría: ninguna por ahora.</strong> Nebula Launcher no envía analítica de uso, identificadores de equipo ni estadísticas de partidas a servidores externos.
              </p>

              <div className="space-y-2">
                <h3 className="text-sm font-bold text-white">1. Cuentas Nebula (Supabase)</h3>
                <p className="text-slate-300">
                  Solo si creas o usas una <strong>Nebula Account</strong> opcional (perfil complementario en la nube para cosméticos, sincronización de perfil y funciones sociales), se guardan en Supabase (configurado únicamente con la <em>publishable key</em>): tu correo electrónico, tu nombre de usuario en el juego, un UUID determinista y, si decides subir una skin, el archivo PNG en el bucket público <code>nebula-skins</code> junto con su modelo (<code>classic</code>/<code>slim</code>).
                </p>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-bold text-white">2. Tokens cifrados localmente (Windows DPAPI)</h3>
                <p className="text-slate-300">
                  Los tokens de sesión (<code>access_token</code> y <code>refresh_token</code>) de Microsoft y de Nebula Account se guardan <strong>únicamente cifrados con Windows DPAPI</strong> (<code>CryptProtectData</code>) en archivos <code>vault/*.dpapi</code> dentro de tu equipo. Nunca se escriben en JSON plano.
                </p>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-bold text-white">3. Archivos locales en tu equipo</h3>
                <p className="text-slate-300">
                  Tus preferencias (<code>config.json</code>), metadatos no sensibles de cuentas (<code>accounts.json</code>), caché de modelo de skin (<code>nebula-skin-models.json</code>) y estadísticas de juego (<code>stats.json</code>) se almacenan exclusivamente en tu carpeta de datos local.
                </p>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-bold text-white">4. Servicios externos cuando los utilizas</h3>
                <ul className="list-disc space-y-1 pl-5 text-slate-300">
                  <li><strong>Mojang / Microsoft:</strong> descarga del juego, autenticación oficial OAuth 2.0 + PKCE y consulta de skins públicas.</li>
                  <li><strong>Modrinth API:</strong> búsqueda y descarga de mods, modpacks, texturas y shaders.</li>
                  <li><strong>GitHub Releases API:</strong> comprobación de nuevas versiones del launcher.</li>
                  <li><strong>bytebin.lucko.me:</strong> únicamente si generas o canjeas un código para compartir un modpack.</li>
                  <li><strong>catbox.moe:</strong> únicamente si pulsas subir una captura de pantalla para compartir su enlace.</li>
                </ul>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-sm font-bold text-white">5. Pestaña Social</h3>
                <p className="text-slate-300">
                  Si inicias sesión con una <strong>Nebula Account</strong>, la sección <strong>Social</strong> utiliza Supabase (tablas <code>nebula_friendships</code> y <code>nebula_messages</code>, además de Realtime Presence) para amistades, solicitudes, estado en línea y chat de texto en tiempo real.
                </p>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end border-t border-white/10 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-xl bg-violet-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-violet-500"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
};
