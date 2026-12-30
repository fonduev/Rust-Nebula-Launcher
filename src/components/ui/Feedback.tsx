import { useEffect, useRef, useState } from "react";
import { Check, CircleAlert, X, type LucideIcon } from "lucide-react";

type Notice = { ok: boolean; text: string };
const notifications = new EventTarget();

export function notify(notice: Notice | null) {
  if (notice) notifications.dispatchEvent(new CustomEvent("notice", { detail: notice }));
}

export function ToastHost() {
  const [notices, setNotices] = useState<(Notice & { id: number })[]>([]);
  useEffect(() => {
    let id = 0;
    const timers = new Set<number>();
    const receive = (event: Event) => {
      const notice = (event as CustomEvent<Notice>).detail;
      const key = ++id;
      setNotices(prev => [...prev.filter(n => n.text !== notice.text).slice(-2), { ...notice, id: key }]);
      const timer = window.setTimeout(() => {
        setNotices(prev => prev.filter(n => n.id !== key));
        timers.delete(timer);
      }, notice.ok ? 3600 : 6500);
      timers.add(timer);
    };
    notifications.addEventListener("notice", receive);
    return () => {
      notifications.removeEventListener("notice", receive);
      timers.forEach(t => clearTimeout(t));
    };
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[200] flex w-80 flex-col gap-2" aria-live="polite">
      {notices.map(({ id, text, ok }) => (
        <div key={id} role={ok ? "status" : "alert"} className="nebula-pop pointer-events-auto flex items-start gap-3 rounded-[10px] border border-[#27272A] bg-[#111113] p-3.5 text-xs text-[#FAFAFA] shadow-xl">
          {ok ? <Check size={16} /> : <CircleAlert size={16} />}
          <span className="max-h-36 min-w-0 flex-1 overflow-auto break-words select-text">{text}</span>
          <button aria-label="Cerrar aviso" className="text-[#A1A1AA] hover:text-[#FAFAFA]" onClick={() => setNotices(prev => prev.filter(n => n.id !== id))}><X size={16} /></button>
        </div>
      ))}
    </div>
  );
}

export function Skeletons({ cards = false, count = 4 }: { cards?: boolean; count?: number }) {
  return (
    <div className={cards ? "contents" : "space-y-2"} role="status" aria-label="Cargando">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} aria-hidden className={`nebula-skeleton flex gap-3 rounded-[10px] border border-[#1F1F23] p-4 ${cards ? "h-[148px]" : "h-[72px] items-center"}`}>
          <div className="h-10 w-10 rounded-lg bg-[#18181B]" />
          <div className="flex-1 space-y-2.5 pt-1">
            <div className="h-2.5 w-2/5 rounded bg-[#18181B]" />
            <div className="h-2 w-3/4 rounded bg-[#18181B]" />
            {cards && <div className="mt-8 h-6 w-24 rounded bg-[#18181B]" />}
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon: Icon, text, action, onClick }: {
  icon: LucideIcon; text: string; action?: string; onClick?: () => void;
}) {
  return (
    <div className="col-span-full flex flex-col items-center justify-center gap-3 px-4 py-10 text-center text-xs text-[#A1A1AA]">
      <Icon className="h-6 w-6 text-[#71717A]" strokeWidth={1.5} />
      <p>{text}</p>
      {onClick && <button type="button" className="obs-btn-secondary px-3 py-2 font-medium" onClick={onClick}>{action}</button>}
    </div>
  );
}

export function useSearchShortcut() {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focusSearch = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.key.toLowerCase() !== "k" || !ref.current) return;
      if (document.querySelector('[role="dialog"], [role="menu"], [data-popover]')) return;
      e.preventDefault();
      ref.current.focus();
      ref.current.select();
    };
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);
  return ref;
}

export function useEscape(open: boolean, close: () => void, priority = false) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    const dismiss = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.repeat) return;
      if (document.querySelector('[role="menu"]')) return;
      if (document.querySelector('[data-close-prompt]') && !priority) return;
      e.stopImmediatePropagation();
      latest.current();
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", dismiss, true);
    return () => window.removeEventListener("keydown", dismiss, true);
  }, [open, priority]);
}
