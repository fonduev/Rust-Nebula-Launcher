import { useEffect, useRef, useState } from "react";
import { Activity, Boxes, Clock3, Crosshair, Download, Monitor, Search } from "lucide-react";
import { nebulaClient, type ClientState } from "../../lib/tauri";

type Props = {
  folder: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  preparing: boolean;
  findApi: () => void;
};

const examples: Record<string, string> = {
  "nebula.fps": "144 FPS", "nebula.xyz": "X 128   Y 72   Z −36", "nebula.clock": "18:42",
};

export function ClientPanel({ folder, busy, setBusy, preparing, findApi }: Props) {
  const [state, setState] = useState<ClientState>();
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const writing = useRef(false);
  const version = useRef(0);

  useEffect(() => {
    let stopped = false;
    let timer: number;
    async function poll() {
      const seq = version.current;
      if (!writing.current) {
        try {
          const result = await nebulaClient(folder, "status");
          if (!stopped && seq === version.current) {
            setState(result);
            setReadError("");
          }
        } catch (e) {
          if (!stopped && seq === version.current) {
            setState(undefined);
            setReadError(String(e));
          }
        }
      }
      if (!stopped) timer = window.setTimeout(poll, 650);
    }
    void poll();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [folder]);

  async function change(id?: string, value?: boolean) {
    if (busy || writing.current) return;
    writing.current = true;
    version.current++;
    setBusy(true);
    setError("");
    try {
      setState(await nebulaClient(folder, id ? "set" : "install", id, value));
    } catch (e) {
      setError(String(e));
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  const { connected, installed, disabled, running, hud, modules = [] } = state ?? {};
  const status = connected ? "En vivo" : disabled ? "Desactivado" : !installed ? "Sin instalar"
    : running ? "Sin conexión" : "Instalado";
  const note = disabled ? "Activa o restaura nebula-client.jar en Mods antes de iniciar."
    : !installed ? "Instala el cliente en esta instancia con el juego cerrado. Los indicadores necesitan Fabric API."
    : connected && hud === "missing" ? "Falta Fabric API para mostrar los indicadores. Instálala y reinicia la instancia."
    : connected && hud === "unsupported" ? "Esta versión del HUD no es compatible. Comprueba las versiones de Minecraft y Fabric API."
    : connected ? "Los cambios se aplican en la partida cuando el módulo los confirma."
    : running ? "Esperando al cliente de esta instancia. Puedes guardar preferencias mientras se conecta."
    : "Inicia esta instancia con Fabric API. Puedes guardar tus preferencias antes de jugar.";

  return <section className="galaxy-scrollbar min-h-0 flex-1 overflow-y-auto p-6">
    <div className="flex items-center gap-3">
      <div className="workshop-icon"><Activity size={19} /></div>
      <div className="flex-1">
        <div className="flex items-center gap-3">
          <h3 className="font-display text-base font-semibold">Nebula Client</h3>
          <span className="rounded-md border border-[#303033] px-2 py-0.5 text-[10px] text-[#A1A1AA]">Beta · Fabric</span>
        </div>
        <p className="mt-1 text-[#A1A1AA]">Controla módulos compatibles sin salir de tu partida.</p>
      </div>
      {state && <span role="status" className="flex items-center gap-2 rounded-full bg-[#202023] px-3 py-1.5 text-[11px]">
        <span className={connected ? "h-1.5 w-1.5 rounded-full bg-[#34D399]" : "h-1.5 w-1.5 rounded-full bg-[#71717A]"} />{status}
      </span>}
    </div>
    {(error || readError) && <p role="alert" className="mt-5 rounded-lg border border-[#343438] p-4 text-[#F4F4F5]">{error || readError}</p>}
    {state && <>
      <div className="my-5 flex items-center gap-4 rounded-[10px] border border-[#2A2A2D] bg-[#18181B] p-4">
        <p className="flex-1 leading-5 text-[#C4C4CC]">{note}</p>
        {!running && !disabled && !connected && <>
          <button className="obs-btn-secondary workshop-action" disabled={busy} onClick={findApi}><Search size={13} /> Fabric API</button>
          {!installed && <button className="obs-btn-primary workshop-action" disabled={busy || preparing}
            onClick={() => void change()}><Download size={14} />Instalar cliente</button>}
        </>}
      </div>
      <div className="grid grid-cols-[1.18fr_1fr] gap-6">
        <div>
          <h4 className="mb-3 font-semibold">Módulos</h4>
          <div className="divide-y divide-[#27272A] rounded-[10px] border border-[#27272A] bg-[#151517]">
            {modules.map(m => {
              const Icon = m.id === "nebula.xyz" ? Crosshair : m.id === "nebula.fps" ? Activity : m.id === "nebula.clock" ? Clock3 : Boxes;
              const unavailable = connected && m.active === null;
              const detail = unavailable ? "No disponible" : connected ? m.active !== m.desired ? "Esperando confirmación"
                : m.active ? "Activo en partida" : "Apagado en partida" : m.desired ? "Activado al iniciar" : "Desactivado al iniciar";
              return <div key={m.id} className="flex items-center gap-3 px-4 py-3.5">
                <Icon size={17} color="#A1A1AA" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium" title={m.id}>{m.title}</div>
                  <div className="mt-1 text-[11px] text-[#A1A1AA]">{detail}</div>
                </div>
                <button className="workshop-switch" role="switch" aria-checked={m.desired} aria-label={m.title}
                  disabled={busy || !installed || disabled || unavailable}
                  onClick={() => void change(m.id, !m.desired)}><span /></button>
              </div>;
            })}
          </div>
        </div>
        <div>
          <h4 className="mb-3 flex items-center gap-2 font-semibold"><Monitor size={14} />Vista previa del HUD</h4>
          <div aria-hidden className="relative flex min-h-[198px] flex-col items-start gap-1 rounded-[10px] border border-[#303033] bg-cover bg-center p-4"
            style={{ backgroundImage: "url(/wallpapers/starry_night.jpg)" }}>
            {modules.filter(m => m.desired && Object.hasOwn(examples, m.id)).map(m =>
              <code className="border-l-2 border-[#A1A1AA] bg-[#09090BE6] px-2 py-1 text-[11px] whitespace-pre" key={m.id}>{examples[m.id]}</code>)}
          </div>
        </div>
      </div>
      <p className="mt-6 border-t border-[#27272A] pt-4 text-[11px] leading-5 text-[#A1A1AA]">
        Los mods con integración en vivo aparecen al conectarse. Los demás archivos JAR se gestionan en Mods y requieren reiniciar Minecraft.
      </p>
    </>}
  </section>;
}
