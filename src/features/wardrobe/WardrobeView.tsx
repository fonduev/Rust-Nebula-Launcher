import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  Paintbrush,
  RefreshCw,
  Search,
  Shirt,
  Sparkles,
  Upload,
} from "lucide-react";
import { HeroSkinCanvas, type SkinPose } from "../../components/skin/HeroSkinCanvas";
import { SkinEditor2DModal } from "./SkinEditor2DModal";
import {
  fetchMojangSkin,
  saveLocalSkin,
  uploadNebulaSkin,
  uploadSkinToMojang,
  validateSkinPng,
  type ClothingItem,
  type StoredAccountMeta,
} from "../../lib/tauri";

interface WardrobeViewProps {
  activeMicrosoftAccount: StoredAccountMeta | null;
  activeNebulaAccount?: StoredAccountMeta | null;
  offlineUsername: string;
  currentSkinUrl: string;
  onApplySkinUrl: (dataUrl: string) => void;
  onNebulaSkinSaved?: (updated: StoredAccountMeta) => Promise<void> | void;
}

const EXAMPLE_UUID = "069a79f444e94726a5befca90e38aaf5";

function copyFlippedX(
  ctx: CanvasRenderingContext2D,
  src: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
) {
  ctx.save();
  ctx.translate(dx + sw, dy);
  ctx.scale(-1, 1);
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
  ctx.restore();
}

function mirrorClassicLimbToModern(
  ctx: CanvasRenderingContext2D,
  src: HTMLImageElement,
  su: number,
  sv: number,
  du: number,
  dv: number,
) {
  // Caras de extremidad clásica 4×12×4 (conversión estándar 64×32 → 64×64)
  copyFlippedX(ctx, src, su + 4, sv, 4, 4, du + 4, dv); // top
  copyFlippedX(ctx, src, su + 8, sv, 4, 4, du + 8, dv); // bottom
  copyFlippedX(ctx, src, su, sv + 4, 4, 12, du + 8, dv + 4); // outer -> left
  copyFlippedX(ctx, src, su + 4, sv + 4, 4, 12, du + 4, dv + 4); // front
  copyFlippedX(ctx, src, su + 8, sv + 4, 4, 12, du, dv + 4); // inner -> right
  copyFlippedX(ctx, src, su + 12, sv + 4, 4, 12, du + 12, dv + 4); // back
}

function hasTransparencyInRegion(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  w: number,
  h: number,
): boolean {
  const { data } = ctx.getImageData(x0, y0, w, h);
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 0xff) return true;
  }
  return false;
}

function clearOpaqueClassicHelm(ctx: CanvasRenderingContext2D) {
  if (hasTransparencyInRegion(ctx, 0, 0, 64, 32)) return;
  // Las skins clásicas 64×32 sin canal alfa (p. ej. Notch) rellenan la capa de casco con negro opaco.
  ctx.clearRect(40, 0, 8, 8);
  ctx.clearRect(48, 0, 8, 8);
  ctx.clearRect(32, 8, 8, 8);
  ctx.clearRect(40, 8, 8, 8);
  ctx.clearRect(48, 8, 8, 8);
  ctx.clearRect(56, 8, 8, 8);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`No se pudo cargar la textura: ${src}`));
    img.src = src;
  });
}

function isValidCatalog(data: unknown): data is ClothingItem[] {
  if (!Array.isArray(data)) return false;
  return data.every((item) => {
    if (!item || typeof item !== "object") return false;
    const o = item as Record<string, unknown>;
    return (
      typeof o.id === "string" &&
      o.id.trim().length > 0 &&
      typeof o.name === "string" &&
      typeof o.category === "string" &&
      typeof o.file === "string" &&
      o.file.toLowerCase().endsWith(".png") &&
      !o.file.includes("..") &&
      !o.file.includes("/") &&
      !o.file.includes("\\")
    );
  });
}

export const WardrobeView: React.FC<WardrobeViewProps> = ({
  activeMicrosoftAccount,
  activeNebulaAccount = null,
  offlineUsername,
  currentSkinUrl,
  onApplySkinUrl,
  onNebulaSkinSaved,
}) => {
  const [pose, setPose] = useState<SkinPose>("idle");
  const [baseSkinUrl, setBaseSkinUrl] = useState<string>(currentSkinUrl);
  const [composedUrl, setComposedUrl] = useState<string>(currentSkinUrl);
  const [variant, setVariant] = useState<"classic" | "slim">("classic");
  const [skinDims, setSkinDims] = useState<string>("64×64");

  const [catalog, setCatalog] = useState<ClothingItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedClothingId, setSelectedClothingId] = useState<string | null>(null);
  const [stealQuery, setStealQuery] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [isDraggingSkin, setIsDraggingSkin] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void fetch("/clothing/catalog.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((json: unknown) => {
        if (!isValidCatalog(json)) {
          throw new Error("catalog.json malformado.");
        }
        setCatalog(json);
      })
      .catch((err) => {
        setStatus({
          ok: false,
          text: err instanceof Error ? err.message : "No se pudo leer catalog.json.",
        });
      });
  }, []);

  useEffect(() => {
    let cancelled = false;

    const compose = async () => {
      try {
        const baseImg = await loadImage(baseSkinUrl);
        const canvas = document.createElement("canvas");
        canvas.width = 64;
        canvas.height = 64;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, 64, 64);

        // Si la skin es clásica 64×32, se dibuja en la mitad superior y se espejan extremidades al formato 64×64
        ctx.drawImage(baseImg, 0, 0, baseImg.width, Math.min(baseImg.height, 64));
        if (baseImg.width === 64 && baseImg.height === 32) {
          clearOpaqueClassicHelm(ctx);
          mirrorClassicLimbToModern(ctx, baseImg, 0, 16, 16, 48); // pierna derecha -> izquierda
          mirrorClassicLimbToModern(ctx, baseImg, 40, 16, 32, 48); // brazo derecho -> izquierdo
        }

        if (selectedClothingId) {
          const item = catalog.find((c) => c.id === selectedClothingId);
          if (item) {
            const overlayImg = await loadImage(`/clothing/${item.file}`);
            ctx.drawImage(overlayImg, 0, 0, 64, 64);
          }
        }

        const dataUrl = canvas.toDataURL("image/png");
        if (cancelled) return;
        setComposedUrl(dataUrl);
        setSkinDims(`${baseImg.width}×${baseImg.height}${selectedClothingId ? " → 64×64" : ""}`);
      } catch (err) {
        if (!cancelled) {
          setStatus({
            ok: false,
            text: err instanceof Error ? err.message : "Error componiendo la skin en Canvas 2D.",
          });
        }
      }
    };

    void compose();
    return () => {
      cancelled = true;
    };
  }, [baseSkinUrl, selectedClothingId, catalog]);

  const categories = useMemo(() => {
    const uniq = Array.from(new Set(catalog.map((c) => c.category)));
    return ["all", ...uniq];
  }, [catalog]);

  const filteredCatalog = useMemo(() => {
    if (selectedCategory === "all") return catalog;
    return catalog.filter((c) => c.category === selectedCategory);
  }, [catalog, selectedCategory]);

  const handleLoadLocalFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setStatus(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Error leyendo archivo PNG."));
        reader.readAsDataURL(file);
      });
      const [w, h] = await validateSkinPng(dataUrl);
      setBaseSkinUrl(dataUrl);
      setSkinDims(`${w}×${h}`);
      setStatus({ ok: true, text: `Skin local cargada y validada (${w}×${h}): ${file.name}` });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleStealSkin = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const query = stealQuery.trim();
      const res = await fetchMojangSkin(query);
      setBaseSkinUrl(res.dataUrl);
      setVariant(res.model === "slim" ? "slim" : "classic");
      setSkinDims(`${res.width}×${res.height}`);
      setStatus({
        ok: true,
        text: `Skin obtenida desde Mojang para ${res.username} (${res.width}×${res.height}, ${res.model})${res.usedExampleUuid ? " usando UUID de ejemplo offline/dev" : ""}.`,
      });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleApplyAndSave = async (overrideUrl?: string) => {
    const targetUrl = overrideUrl ?? composedUrl;
    setBusy(true);
    setStatus(null);
    try {
      const [w, h] = await validateSkinPng(targetUrl);
      const saved = await saveLocalSkin(targetUrl);
      if (overrideUrl) {
        setBaseSkinUrl(targetUrl);
        setSelectedClothingId(null);
      }
      setComposedUrl(targetUrl);
      onApplySkinUrl(targetUrl);
      setStatus({
        ok: true,
        text: `Skin aplicada en Inicio y guardada en sandbox (${w}×${h}, ${saved.sizeBytes} B): ${saved.path}`,
      });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadComposed = (overrideUrl?: string) => {
    const a = document.createElement("a");
    a.href = overrideUrl ?? composedUrl;
    a.download = "nebula_skin.png";
    a.click();
  };

  const handleSaveNebulaSkin = async (overrideUrl?: string) => {
    if (!activeNebulaAccount) return;
    const targetUrl = overrideUrl ?? composedUrl;
    setBusy(true);
    setStatus(null);
    try {
      const updated = await uploadNebulaSkin(activeNebulaAccount.id, targetUrl, variant);
      if (overrideUrl) {
        setBaseSkinUrl(targetUrl);
        setSelectedClothingId(null);
      }
      setComposedUrl(targetUrl);
      onApplySkinUrl(targetUrl);
      await onNebulaSkinSaved?.(updated);
      setStatus({
        ok: true,
        text: `Skin subida a Supabase Storage y vinculada a ${updated.username}: ${updated.skinUrl ?? "OK"}`,
      });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleUploadMojang = async () => {
    if (!activeMicrosoftAccount) {
      setStatus({
        ok: false,
        text: "La subida a Mojang requiere una cuenta Microsoft verificada (PKCE activo).",
      });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const msg = await uploadSkinToMojang(activeMicrosoftAccount.id, variant, composedUrl);
      setStatus({ ok: true, text: msg });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDraggingSkin) setIsDraggingSkin(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setIsDraggingSkin(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingSkin(false);
        const file = e.dataTransfer.files?.[0];
        if (!file) return;
        if (!file.name.toLowerCase().endsWith(".png") && file.type !== "image/png") {
          setStatus({ ok: false, text: "Solo se aceptan archivos PNG (64×64 o 64×32)." });
          return;
        }
        void handleLoadLocalFile(file);
      }}
      className={`relative z-10 grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden px-6 pb-6 pt-3 transition lg:grid-cols-12 ${
        isDraggingSkin ? "rounded-3xl ring-2 ring-inset ring-violet-400/80 bg-violet-500/10" : ""
      }`}
    >
      {isDraggingSkin && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#04050d]/80">
          <div className="galaxy-glass-strong flex flex-col items-center gap-2 rounded-3xl border-2 border-dashed border-violet-400 px-10 py-8 text-center shadow-2xl">
            <Upload className="h-10 w-10 text-violet-300" />
            <div className="text-lg font-bold text-white">Suelta tu skin PNG aquí</div>
            <div className="text-xs text-slate-300">Compatible con 64×64 y clásica 64×32</div>
          </div>
        </div>
      )}
      {/* Izquierda: Visor 3D en vivo */}
      <section className="galaxy-glass flex min-h-[320px] flex-col items-center justify-center rounded-3xl p-4 lg:col-span-5">
        <HeroSkinCanvas
          skinUrl={composedUrl}
          playerName={activeMicrosoftAccount?.username || offlineUsername || "Steve"}
          accountStatus={`Skin ${skinDims} · ${variant}`}
          pose={pose}
          onChangePose={setPose}
        />
      </section>

      {/* Derecha: Editor, Búsqueda de skins, Compositor de ropa y Subida */}
      <section className="galaxy-glass hud-edge-pink galaxy-scrollbar flex flex-col gap-4 overflow-y-auto rounded-2xl p-5 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-pink-400/35 bg-pink-500/15 shadow-[0_0_18px_rgba(244,114,182,0.18)]">
              <Shirt className="h-4 w-4 text-pink-200" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-white">Armario 3D y Compositor de Skins</h1>
              <p className="text-[11px] text-slate-400">
                Editor PNG (64×64 / 64×32), búsqueda de skins y prendas desde <code>clothing/catalog.json</code>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setEditorOpen(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-pink-400/40 bg-pink-500/15 px-3 py-1.5 font-semibold text-pink-100 transition hover:bg-pink-500/25"
            >
              <Paintbrush className="h-3.5 w-3.5" />
              Taller de Skins 2D
            </button>
            {(["classic", "slim"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setVariant(v)}
                className={`cursor-pointer rounded-lg border px-2.5 py-1 font-medium capitalize ${
                  variant === v
                    ? "border-pink-400/65 bg-pink-500/25 text-white"
                    : "border-white/10 bg-black/30 text-slate-300"
                }`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>

        {status && (
          <div
            className={`rounded-xl border px-3.5 py-2 text-xs ${
              status.ok
                ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-100"
                : "border-rose-400/35 bg-rose-500/15 text-rose-100"
            }`}
          >
            {status.text}
          </div>
        )}

        {/* 1. Carga local + 2. Buscar skin por usuario */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-white/10 bg-black/30 p-3.5 text-xs">
            <div className="font-display text-sm font-semibold text-white">1. Cargar skin PNG local</div>
            <p className="text-[11px] text-slate-400">
              Acepta <code>64×64</code> o clásica <code>64×32</code>. Validada en Rust.
            </p>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-violet-400/40 bg-violet-500/10 px-3 py-2.5 font-medium text-violet-100 transition hover:bg-violet-500/20">
              <Upload className="h-3.5 w-3.5" />
              <span>Seleccionar PNG</span>
              <input
                type="file"
                accept="image/png"
                className="hidden"
                onChange={(e) => {
                  void handleLoadLocalFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
          </div>

          <div className="space-y-2 rounded-xl border border-white/10 bg-black/30 p-3.5 text-xs">
            <div className="font-display text-sm font-semibold text-white">2. Buscar skin por usuario</div>
            <p className="text-[11px] text-slate-400">
              Username o UUID. Vacío usa ejemplo offline/dev (<code>{EXAMPLE_UUID.slice(0, 8)}…</code>).
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleStealSkin();
              }}
              className="flex gap-1.5"
            >
              <input
                type="text"
                value={stealQuery}
                onChange={(e) => setStealQuery(e.target.value)}
                placeholder="Username o UUID..."
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/40 px-2.5 py-2 font-mono text-[11px] text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl bg-sky-600 px-3 py-2 font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
              >
                {busy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                Obtener
              </button>
            </form>
          </div>
        </div>

        {/* 3. Compositor de ropa (Canvas 2D) */}
        <div className="space-y-2.5 rounded-xl border border-white/10 bg-black/30 p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-display text-sm font-semibold text-white">3. Compositor de ropa (Canvas 2D)</div>
              <p className="text-[11px] text-slate-400">
                Combina skin base + prenda seleccionada y actualiza el visor 3D al instante.
              </p>
            </div>
            <div className="flex flex-wrap gap-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`cursor-pointer rounded-lg px-2 py-1 text-[10px] font-medium uppercase ${
                    selectedCategory === cat
                      ? "bg-violet-500/35 text-white"
                      : "bg-white/8 text-slate-300 hover:bg-white/15"
                  }`}
                >
                  {cat === "all" ? "Todas" : cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => setSelectedClothingId(null)}
              className={`cursor-pointer rounded-xl border p-2.5 text-left transition ${
                selectedClothingId === null
                  ? "border-violet-400 bg-violet-500/20 text-white"
                  : "border-white/10 bg-black/25 text-slate-300 hover:border-white/25"
              }`}
            >
              <div className="text-sm">✨</div>
              <div className="mt-1 font-semibold">Sin prenda</div>
              <div className="text-[10px] text-slate-400">Solo skin base</div>
            </button>

            {filteredCatalog.map((item) => {
              const active = selectedClothingId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedClothingId(item.id)}
                  className={`cursor-pointer rounded-xl border p-2.5 text-left transition ${
                    active
                      ? "border-violet-400 bg-violet-500/20 text-white"
                      : "border-white/10 bg-black/25 text-slate-300 hover:border-white/25"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm">{item.icon}</span>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] uppercase text-slate-300">
                      {item.category}
                    </span>
                  </div>
                  <div className="mt-1 truncate font-semibold text-white">{item.name}</div>
                  <div className="line-clamp-1 text-[10px] text-slate-400">{item.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 4. Acciones finales */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleApplyAndSave()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Aplicar en Inicio y guardar
            </button>
            {activeNebulaAccount && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveNebulaSkin()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/20 px-3.5 py-2 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Guardar como mi skin Nebula
              </button>
            )}
            <button
              type="button"
              onClick={() => handleDownloadComposed()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/15"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar PNG
            </button>
          </div>

          <button
            type="button"
            disabled={busy || !activeMicrosoftAccount}
            title={
              activeMicrosoftAccount
                ? "Subir skin compuesta a api.minecraftservices.com"
                : "Requiere iniciar sesión con una cuenta Microsoft verificada (PKCE)"
            }
            onClick={() => void handleUploadMojang()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {activeMicrosoftAccount ? "Subir a Mojang" : "Subir a Mojang (requiere Microsoft)"}
          </button>
        </div>
      </section>

      <SkinEditor2DModal
        open={editorOpen}
        initialSkinUrl={selectedClothingId ? composedUrl : baseSkinUrl}
        isComposed64={Boolean(selectedClothingId)}
        playerName={activeMicrosoftAccount?.username || activeNebulaAccount?.username || offlineUsername || "Steve"}
        hasNebulaAccount={Boolean(activeNebulaAccount)}
        busy={busy}
        onClose={() => setEditorOpen(false)}
        onLivePreviewChange={(url) => setComposedUrl(url)}
        onSaveLocal={async (url) => {
          await handleApplyAndSave(url);
        }}
        onSaveNebula={async (url) => {
          await handleSaveNebulaSkin(url);
        }}
        onDownloadPng={(url) => handleDownloadComposed(url)}
      />
    </div>
  );
};
