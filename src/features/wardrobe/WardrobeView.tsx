import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Cloud,
  Download,
  MoreHorizontal,
  Paintbrush,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";
import { FloatingMenu } from "../../components/ui/FloatingMenu";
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
  copyFlippedX(ctx, src, su + 4, sv, 4, 4, du + 4, dv);
  copyFlippedX(ctx, src, su + 8, sv, 4, 4, du + 8, dv);
  copyFlippedX(ctx, src, su, sv + 4, 4, 12, du + 8, dv + 4);
  copyFlippedX(ctx, src, su + 4, sv + 4, 4, 12, du + 4, dv + 4);
  copyFlippedX(ctx, src, su + 8, sv + 4, 4, 12, du, dv + 4);
  copyFlippedX(ctx, src, su + 12, sv + 4, 4, 12, du + 12, dv + 4);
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
    img.onerror = () => reject(new Error("No se pudo cargar la textura."));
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
  const [moreMenuAnchor, setMoreMenuAnchor] = useState<HTMLElement | null>(null);

  useEffect(() => {
    void fetch("/clothing/catalog.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((json: unknown) => {
        if (!isValidCatalog(json)) {
          throw new Error("Catálogo de accesorios no válido.");
        }
        setCatalog(json);
      })
      .catch((err) => {
        setStatus({
          ok: false,
          text: err instanceof Error ? err.message : "No se pudieron cargar los accesorios.",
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

        ctx.drawImage(baseImg, 0, 0, baseImg.width, Math.min(baseImg.height, 64));
        if (baseImg.width === 64 && baseImg.height === 32) {
          clearOpaqueClassicHelm(ctx);
          mirrorClassicLimbToModern(ctx, baseImg, 0, 16, 16, 48);
          mirrorClassicLimbToModern(ctx, baseImg, 40, 16, 32, 48);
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
        setSkinDims(`${baseImg.width}×${baseImg.height}`);
      } catch (err) {
        if (!cancelled) {
          setStatus({
            ok: false,
            text: err instanceof Error ? err.message : "No se pudo componer la skin.",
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
      setStatus({ ok: true, text: `Skin cargada (${w}×${h}): ${file.name}` });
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
      const res = await fetchMojangSkin(stealQuery.trim());
      setBaseSkinUrl(res.dataUrl);
      setVariant(res.model === "slim" ? "slim" : "classic");
      setSkinDims(`${res.width}×${res.height}`);
      setStatus({
        ok: true,
        text: `Skin de ${res.username} lista (${res.width}×${res.height}).`,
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
      await validateSkinPng(targetUrl);
      await saveLocalSkin(targetUrl);
      if (overrideUrl) {
        setBaseSkinUrl(targetUrl);
        setSelectedClothingId(null);
      }
      setComposedUrl(targetUrl);
      onApplySkinUrl(targetUrl);
      setStatus({ ok: true, text: "Skin aplicada y guardada." });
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
      setStatus({ ok: true, text: `Skin guardada en tu cuenta ${updated.username}.` });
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
        text: "Necesitas iniciar sesión con Microsoft para subir tu skin a Mojang.",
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
      className={`relative z-10 grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden px-6 pb-6 pt-4 lg:grid-cols-12 ${
        isDraggingSkin ? "ring-1 ring-inset ring-[#FAFAFA]/40" : ""
      }`}
    >
      {isDraggingSkin && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#09090B]/85">
          <div className="flex flex-col items-center gap-2 rounded-[10px] border border-dashed border-[#FAFAFA]/40 bg-[#111113] px-10 py-8 text-center">
            <Upload className="h-8 w-8 text-[#FAFAFA]" />
            <div className="text-base font-semibold text-[#FAFAFA]">Suelta tu skin PNG</div>
            <div className="text-xs text-[#A1A1AA]">64×64 o 64×32</div>
          </div>
        </div>
      )}

      {/* Izquierda: Visor 3D en vivo */}
      <section className="flex min-h-[320px] flex-col items-center justify-center rounded-[10px] border border-[#1F1F23] bg-[#111113] p-4 lg:col-span-5">
        <HeroSkinCanvas
          skinUrl={composedUrl}
          playerName={activeMicrosoftAccount?.username || activeNebulaAccount?.username || offlineUsername || "Steve"}
          accountStatus={`${skinDims} · ${variant === "slim" ? "Slim" : "Clásico"}`}
          pose={pose}
          onChangePose={setPose}
        />
      </section>

      {/* Derecha: controles limpios */}
      <section className="galaxy-scrollbar flex flex-col gap-4 overflow-y-auto rounded-[10px] border border-[#1F1F23] bg-[#111113] p-5 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F1F23] pb-3.5">
          <h1 className="font-display text-lg font-semibold text-[#FAFAFA]">Armario</h1>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setEditorOpen(true)}
              className="obs-btn-secondary inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 font-medium"
            >
              <Paintbrush className="h-3.5 w-3.5" />
              Editor 2D
            </button>
            <div className="flex rounded-[7px] border border-[#27272A] bg-[#18181B] p-0.5">
              {(["classic", "slim"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setVariant(v)}
                  className={`cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    variant === v
                      ? "bg-[#27272A] text-[#FAFAFA]"
                      : "text-[#71717A] hover:text-[#FAFAFA]"
                  }`}
                >
                  {v === "classic" ? "Clásico" : "Slim"}
                </button>
              ))}
            </div>
          </div>
        </div>

        {status && (
          <div
            className={`rounded-[8px] border px-3.5 py-2 text-xs ${
              status.ok
                ? "border-[#27272A] bg-[#18181B] text-[#FAFAFA]"
                : "border-[#EF4444]/40 bg-[#18181B] text-[#FCA5A5]"
            }`}
          >
            {status.text}
          </div>
        )}

        {/* Barra horizontal compacta: Subir PNG + Buscar por usuario en una sola línea */}
        <div className="flex flex-wrap items-center gap-2 rounded-[8px] border border-[#1F1F23] bg-[#09090B] p-2 text-xs">
          <label className="obs-btn-secondary inline-flex shrink-0 cursor-pointer items-center gap-1.5 px-3 py-1.5 font-medium">
            <Upload className="h-3.5 w-3.5" />
            <span>Subir PNG</span>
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

          <div className="h-5 w-px bg-[#1F1F23]" />

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleStealSkin();
            }}
            className="flex min-w-[200px] flex-1 items-center gap-1.5"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
              <input
                type="text"
                value={stealQuery}
                onChange={(e) => setStealQuery(e.target.value)}
                placeholder="Buscar por usuario o UUID..."
                className="w-full rounded-[6px] border border-[#27272A] bg-[#18181B] py-1.5 pl-8 pr-2.5 text-xs text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#FAFAFA]/40 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="obs-btn-secondary inline-flex shrink-0 cursor-pointer items-center gap-1 px-3 py-1.5 font-medium disabled:opacity-50"
            >
              {busy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : "Buscar"}
            </button>
          </form>
        </div>

        {/* Accesorios */}
        <div className="space-y-3 rounded-[10px] border border-[#1F1F23] bg-[#09090B] p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-medium text-[#FAFAFA]">Accesorios</div>
            <div className="flex flex-wrap gap-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`cursor-pointer rounded-[6px] px-2 py-1 text-[10px] font-medium capitalize transition-colors ${
                    selectedCategory === cat
                      ? "bg-[#27272A] text-[#FAFAFA]"
                      : "text-[#71717A] hover:bg-[#18181B] hover:text-[#FAFAFA]"
                  }`}
                >
                  {cat === "all" ? "Todos" : cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => setSelectedClothingId(null)}
              className={`cursor-pointer rounded-[8px] border p-2.5 text-left transition-colors ${
                selectedClothingId === null
                  ? "border-[#FAFAFA] bg-[#18181B] text-[#FAFAFA]"
                  : "border-[#1F1F23] bg-[#111113] text-[#A1A1AA] hover:border-[#2E2E34] hover:text-[#FAFAFA]"
              }`}
            >
              <div className="font-medium text-[#FAFAFA]">Sin accesorio</div>
              <div className="mt-0.5 text-[10px] text-[#71717A]">Solo skin base</div>
            </button>

            {filteredCatalog.map((item) => {
              const active = selectedClothingId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedClothingId(item.id)}
                  className={`cursor-pointer rounded-[8px] border p-2.5 text-left transition-colors ${
                    active
                      ? "border-[#FAFAFA] bg-[#18181B] text-[#FAFAFA]"
                      : "border-[#1F1F23] bg-[#111113] text-[#A1A1AA] hover:border-[#2E2E34] hover:text-[#FAFAFA]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-[#FAFAFA]">{item.name}</span>
                    <span className="shrink-0 text-[9px] uppercase text-[#71717A]">
                      {item.category}
                    </span>
                  </div>
                  <div className="mt-0.5 line-clamp-1 text-[10px] text-[#71717A]">{item.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Acciones finales: 1 CTA primario blanco + menú ⋯ para acciones secundarias */}
        <div className="flex items-center justify-between gap-2 border-t border-[#1F1F23] pt-3.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleApplyAndSave()}
            className="obs-btn-primary inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Aplicar skin
          </button>

          <button
            type="button"
            aria-label="Más acciones de skin"
            aria-haspopup="menu"
            aria-expanded={Boolean(moreMenuAnchor)}
            onClick={(e) => {
              const el = e.currentTarget;
              setMoreMenuAnchor((prev) => (prev ? null : el));
            }}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 text-xs font-medium transition-colors ${
              moreMenuAnchor
                ? "border-[#2E2E34] bg-[#27272A] text-[#FAFAFA]"
                : "border-[#27272A] bg-[#18181B] text-[#A1A1AA] hover:text-[#FAFAFA]"
            }`}
          >
            <MoreHorizontal className="h-4 w-4" />
            <span>Más</span>
          </button>

          <FloatingMenu
            open={Boolean(moreMenuAnchor)}
            anchorEl={moreMenuAnchor}
            onClose={() => setMoreMenuAnchor(null)}
            align="right"
            width={224}
            items={[
              ...(activeNebulaAccount
                ? [
                    {
                      label: "Guardar en cuenta",
                      icon: <Cloud className="h-3.5 w-3.5" />,
                      disabled: busy,
                      onClick: () => void handleSaveNebulaSkin(),
                    },
                  ]
                : []),
              {
                label: "Exportar PNG",
                icon: <Download className="h-3.5 w-3.5" />,
                onClick: () => handleDownloadComposed(),
              },
              {
                label: activeMicrosoftAccount ? "Subir a Mojang" : "Subir a Mojang (Microsoft)",
                icon: <Sparkles className="h-3.5 w-3.5" />,
                disabled: busy || !activeMicrosoftAccount,
                dividerBefore: true,
                onClick: () => void handleUploadMojang(),
              },
            ]}
          />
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
