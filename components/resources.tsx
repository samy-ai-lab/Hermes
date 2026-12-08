"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import { useOrg } from "@/lib/org-context";
import { useToast } from "@/components/providers";
import { Button, Card, Icon, cn, inputClass } from "@/components/ui";
import {
  ACCEPT,
  MAX_RESOURCES,
  type Draft,
  type Resource,
  fileLabel,
  linkLabel,
  normalizeUrl,
  saveDraft,
  sizeLabel,
  toDrafts,
} from "@/lib/resources";

// ---------- Préparer des ressources (création de mission, ou ajout sur une mission) ----------

/**
 * Liens, images et documents à joindre. Sur téléphone, « Image ou document » propose
 * l'appareil photo, la galerie ou les fichiers ; sur ordinateur on peut aussi glisser-déposer
 * ou coller une capture d'écran (Ctrl+V).
 */
export function ResourcePicker({ drafts, onChange, room = MAX_RESOURCES }: { drafts: Draft[]; onChange: (d: Draft[]) => void; room?: number }) {
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [linking, setLinking] = useState(false);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const full = drafts.length >= room;

  const addFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      const free = room - drafts.length;
      if (free <= 0) return toast(`${MAX_RESOURCES} ressources au plus par mission.`, "error");
      setBusy(true);
      const { drafts: ready, refused } = await toDrafts(files.slice(0, free));
      setBusy(false);
      if (files.length > free) refused.push(`${files.length - free} fichier(s) en trop : ${MAX_RESOURCES} ressources au plus`);
      if (refused.length) toast(refused.join(" · "), "error");
      if (ready.length) onChange([...drafts, ...ready]);
    },
    [drafts, onChange, room, toast]
  );

  function addLink() {
    const clean = normalizeUrl(url);
    if (!clean) return setLinkError("Colle une adresse web complète, par exemple un lien Google Drive.");
    onChange([...drafts, { key: crypto.randomUUID(), kind: "lien", url: clean, title: title.trim() || linkLabel(clean) }]);
    setUrl("");
    setTitle("");
    setLinkError(null);
    setLinking(false);
  }

  function remove(key: string) {
    const d = drafts.find((x) => x.key === key);
    if (d && d.kind !== "lien" && d.preview) URL.revokeObjectURL(d.preview);
    onChange(drafts.filter((x) => x.key !== key));
  }

  return (
    <div
      className={cn("flex flex-col gap-3 rounded-md border-2 border-dashed p-3 transition-colors", dragging ? "border-brand bg-brand-soft" : "border-rule")}
      onPaste={(e) => {
        const files = Array.from(e.clipboardData.files ?? []) as File[];
        if (files.length) {
          e.preventDefault();
          addFiles(files);
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        addFiles(Array.from(e.dataTransfer.files ?? []) as File[]);
      }}
    >
      {drafts.length > 0 && (
        <ul className="flex flex-col gap-2">
          {drafts.map((d) => (
            <li key={d.key} className="flex items-center gap-3 rounded-sm bg-white p-2 shadow-card">
              {d.kind === "image" && d.preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={d.preview} alt="" className="h-11 w-11 shrink-0 rounded-sm object-cover" />
              ) : (
                <KindBadge kind={d.kind} label={d.kind === "lien" ? undefined : fileLabel(d.file.type, d.file.name)} />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-bold">{d.title}</span>
                <span className="block truncate text-[12px] text-muted">{d.kind === "lien" ? d.url : sizeLabel(d.file.size)}</span>
              </span>
              <button type="button" onClick={() => remove(d.key)} aria-label={`Retirer ${d.title}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-paper hover:text-late">
                <Icon name="close" size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {linking ? (
        <div className="flex flex-col gap-2 rounded-sm bg-white p-3 shadow-card">
          <input
            className={inputClass}
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setLinkError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addLink();
              }
            }}
            placeholder="https://drive.google.com/…"
            inputMode="url"
            aria-label="Adresse du lien"
            autoFocus
          />
          <input
            className={inputClass}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addLink();
              }
            }}
            placeholder={url && normalizeUrl(url) ? `Nom (sinon « ${linkLabel(normalizeUrl(url)!)} »)` : "Nom du lien (facultatif)"}
            aria-label="Nom du lien"
            maxLength={120}
          />
          {linkError && <p className="text-[13px] font-semibold text-late">{linkError}</p>}
          <div className="flex items-center gap-3">
            <Button type="button" variant="secondary" onClick={addLink}>
              Ajouter le lien
            </Button>
            <Button type="button" variant="link" onClick={() => setLinking(false)}>
              Annuler
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={full} onClick={() => setLinking(true)} className={pickBtn}>
            <Icon name="link" size={18} /> Lien
          </button>
          <button type="button" disabled={full || busy} onClick={() => fileInput.current?.click()} className={pickBtn}>
            <Icon name="clip" size={18} /> {busy ? "Préparation…" : "Image ou document"}
          </button>
          <span className="text-[12px] text-muted">
            {full ? `${MAX_RESOURCES} au plus` : "PDF, Excel, Word, images · 10 Mo max · tu peux aussi coller ou glisser"}
          </span>
        </div>
      )}
      <input
        ref={fileInput}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          addFiles(Array.from(e.target.files ?? []) as File[]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

const pickBtn =
  "inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-ink bg-white px-4 text-[14px] font-bold shadow-[0_2px_0_#14213D] active:translate-y-[2px] active:shadow-none disabled:opacity-40";

function KindBadge({ kind, label }: { kind: "lien" | "image" | "fichier"; label?: string }) {
  const tone =
    kind === "lien"
      ? "bg-run-soft text-ink"
      : label === "PDF"
      ? "bg-late-soft text-late"
      : label === "Excel"
      ? "bg-done-soft text-done"
      : label === "Word"
      ? "bg-run-soft text-run"
      : "bg-brand-soft text-brand-ink";
  return (
    <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-sm text-[11px] font-bold", tone)}>
      {kind === "lien" ? <Icon name="link" size={20} /> : label === "Image" || !label ? <Icon name="file" size={20} /> : label}
    </span>
  );
}

// ---------- Ressources d'une mission ----------

export function MissionResources({ mission, parent }: { mission: any; parent?: any | null }) {
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<Resource[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [adding, setAdding] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [saving, setSaving] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);

  const meId = o.me?.id;
  const amAssignee = o.assigneesOf(mission.id).some((p: any) => p.id === meId);
  const canManage = o.canManage(mission);
  const canAdd = canManage || amAssignee;

  const load = useCallback(async () => {
    const ids = [mission.id, ...(parent ? [parent.id] : [])];
    const { data } = await supabase.from("mission_resources").select("*").in("mission_id", ids).order("created_at");
    const list: Resource[] = data ?? [];
    setItems(list);
    setLoaded(true);
    const imgs = list.filter((r) => r.kind === "image" && r.file_path).map((r) => r.file_path!);
    if (imgs.length) {
      const { data: signed } = await supabase.storage.from("ressources").createSignedUrls(imgs, 3600);
      const map: Record<string, string> = {};
      (signed ?? []).forEach((s: any) => s.signedUrl && (map[s.path] = s.signedUrl));
      setUrls(map);
    }
  }, [mission.id, parent?.id, supabase]);

  useEffect(() => {
    load();
  }, [load]);

  const own = items.filter((r) => r.mission_id === mission.id);
  const inherited = parent ? items.filter((r) => r.mission_id === parent.id) : [];
  const images = [...own, ...inherited].filter((r) => r.kind === "image");
  const room = MAX_RESOURCES - own.length;

  async function open(r: Resource) {
    if (r.kind === "lien") return window.open(r.url!, "_blank", "noopener,noreferrer");
    const { data, error } = await supabase.storage.from("ressources").createSignedUrl(r.file_path!, 600, { download: r.kind === "fichier" ? r.title : undefined });
    if (error || !data) return toast("Le fichier n'a pas pu être ouvert.", "error");
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function remove(r: Resource) {
    const { error } = await supabase.from("mission_resources").delete().eq("id", r.id);
    if (error) return toast(error.message, "error");
    if (r.file_path) await supabase.storage.from("ressources").remove([r.file_path]);
    toast("Ressource retirée");
    load();
  }

  async function save() {
    setSaving(true);
    const errors: string[] = [];
    for (const d of drafts) {
      const err = await saveDraft(supabase, mission.id, d);
      if (err) errors.push(err);
    }
    setSaving(false);
    drafts.forEach((d) => d.kind !== "lien" && d.preview && URL.revokeObjectURL(d.preview));
    setDrafts([]);
    setAdding(false);
    await load();
    if (errors.length) toast(errors.join(" · "), "error");
    else toast(drafts.length > 1 ? `${drafts.length} ressources ajoutées` : "Ressource ajoutée");
  }

  if (!loaded || (items.length === 0 && !canAdd)) return null;

  const canDelete = (r: Resource) => r.mission_id === mission.id && (r.created_by === meId || canManage);

  return (
    <Card className="flex flex-col gap-3 p-4 lg:p-5">
      <div className="flex items-center gap-3">
        <h2 className="text-[17px] font-bold">Ressources</h2>
        {items.length > 0 && <span className="text-[14px] text-muted">{items.length}</span>}
        {canAdd && !adding && room > 0 && (
          <Button variant="link" className="ml-auto" onClick={() => setAdding(true)}>
            Ajouter
          </Button>
        )}
      </div>

      {items.length === 0 && !adding && (
        <p className="text-[14px] text-muted">Aucune ressource. Ajoute un lien Drive, des images d'inspiration ou un document utile (PDF, Excel…).</p>
      )}

      {own.length > 0 && <ResourceList items={own} urls={urls} images={images} onOpen={open} onView={setViewer} onRemove={remove} canDelete={canDelete} />}

      {inherited.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-rule pt-3">
          <p className="text-[13px] font-semibold text-muted">De la mission principale « {parent?.title} »</p>
          <ResourceList items={inherited} urls={urls} images={images} onOpen={open} onView={setViewer} onRemove={remove} canDelete={canDelete} />
        </div>
      )}

      {adding && (
        <div className="flex flex-col gap-3 border-t border-rule pt-3">
          <ResourcePicker drafts={drafts} onChange={setDrafts} room={room} />
          <div className="flex items-center gap-3">
            <Button disabled={saving || drafts.length === 0} onClick={save}>
              {saving ? "Envoi…" : drafts.length > 1 ? `Ajouter les ${drafts.length} ressources` : "Ajouter"}
            </Button>
            <Button
              variant="link"
              onClick={() => {
                drafts.forEach((d) => d.kind !== "lien" && d.preview && URL.revokeObjectURL(d.preview));
                setDrafts([]);
                setAdding(false);
              }}
            >
              Annuler
            </Button>
          </div>
        </div>
      )}

      {viewer !== null && images[viewer] && (
        <ImageViewer images={images} urls={urls} index={viewer} onIndex={setViewer} onClose={() => setViewer(null)} onDownload={open} />
      )}
    </Card>
  );
}

function ResourceList({
  items,
  urls,
  images,
  onOpen,
  onView,
  onRemove,
  canDelete,
}: {
  items: Resource[];
  urls: Record<string, string>;
  images: Resource[];
  onOpen: (r: Resource) => void;
  onView: (i: number) => void;
  onRemove: (r: Resource) => void;
  canDelete: (r: Resource) => boolean;
}) {
  const pics = items.filter((r) => r.kind === "image");
  const rest = items.filter((r) => r.kind !== "image");
  return (
    <div className="flex flex-col gap-2.5">
      {pics.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {pics.map((r) => (
            <div key={r.id} className="group relative aspect-square overflow-hidden rounded-sm bg-paper">
              <button type="button" onClick={() => onView(images.findIndex((x) => x.id === r.id))} className="block h-full w-full" aria-label={`Voir ${r.title}`}>
                {urls[r.file_path!] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={urls[r.file_path!]} alt={r.title} loading="lazy" className="h-full w-full object-cover transition-transform group-hover:scale-[1.03]" />
                ) : (
                  <span className="grid h-full place-items-center text-muted">
                    <Icon name="image" />
                  </span>
                )}
              </button>
              {canDelete(r) && (
                <button
                  type="button"
                  onClick={() => onRemove(r)}
                  aria-label={`Retirer ${r.title}`}
                  className="absolute right-1 top-1 grid h-9 w-9 place-items-center rounded-full bg-ink/70 text-white hover:bg-late"
                >
                  <Icon name="close" size={16} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {rest.map((r) => (
        <div key={r.id} className="flex items-center gap-3 rounded-sm bg-paper p-2">
          <button type="button" onClick={() => onOpen(r)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <KindBadge kind={r.kind} label={r.kind === "lien" ? undefined : fileLabel(r.mime, r.title)} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-bold underline decoration-brand decoration-2 underline-offset-4">{r.title}</span>
              <span className="block truncate text-[12px] text-muted">
                {r.kind === "lien" ? linkLabel(r.url!) : `${fileLabel(r.mime, r.title)} · ${sizeLabel(r.size_bytes)}`}
              </span>
            </span>
          </button>
          {canDelete(r) && (
            <button type="button" onClick={() => onRemove(r)} aria-label={`Retirer ${r.title}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-white hover:text-late">
              <Icon name="close" size={18} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/** Image en grand : flèches, balayage sur téléphone, Échap pour fermer. */
function ImageViewer({
  images,
  urls,
  index,
  onIndex,
  onClose,
  onDownload,
}: {
  images: Resource[];
  urls: Record<string, string>;
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  onDownload: (r: Resource) => void;
}) {
  const startX = useRef<number | null>(null);
  const r = images[index];
  const go = useCallback((d: number) => onIndex((index + d + images.length) % images.length), [index, images.length, onIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [go, onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={r.title}
      className="fixed inset-0 z-[200] flex flex-col text-white"
      style={{ background: "#0E172C" }}
      onTouchStart={(e) => (startX.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (startX.current === null) return;
        const dx = e.changedTouches[0].clientX - startX.current;
        if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        startX.current = null;
      }}
    >
      <div className="flex items-center gap-2 px-3 pb-2 pt-[max(12px,env(safe-area-inset-top))]">
        <p className="min-w-0 flex-1 truncate text-[15px] font-bold">{r.title}</p>
        {images.length > 1 && (
          <span className="text-[14px] text-ink-muted">
            {index + 1} / {images.length}
          </span>
        )}
        <button type="button" onClick={() => onDownload({ ...r, kind: "fichier" })} aria-label="Télécharger" className="grid h-11 w-11 place-items-center rounded-full hover:bg-ink-2">
          <Icon name="download" />
        </button>
        <button type="button" onClick={onClose} aria-label="Fermer" className="grid h-11 w-11 place-items-center rounded-full hover:bg-ink-2">
          <Icon name="close" />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-[max(16px,env(safe-area-inset-bottom))]" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={urls[r.file_path!]} alt={r.title} className="max-h-full max-w-full rounded-sm object-contain" />
        {images.length > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label="Image précédente" className="absolute left-2 hidden h-12 w-12 place-items-center rounded-full bg-ink-2/80 hover:bg-ink-2 sm:grid">
              <Icon name="back" />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Image suivante" className="absolute right-2 hidden h-12 w-12 place-items-center rounded-full bg-ink-2/80 hover:bg-ink-2 sm:grid">
              <Icon name="chevron" />
            </button>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
