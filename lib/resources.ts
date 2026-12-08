/** Ressources d'une mission : liens, images et petits documents. */

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_RESOURCES = 15;

export type ResourceKind = "lien" | "image" | "fichier";

export type Resource = {
  id: string;
  mission_id: string;
  kind: ResourceKind;
  title: string;
  url: string | null;
  file_path: string | null;
  mime: string | null;
  size_bytes: number | null;
  created_by: string;
  created_at: string;
};

/** Ressource en préparation (avant que la mission existe, ou avant l'envoi). */
export type Draft =
  | { key: string; kind: "lien"; title: string; url: string }
  | { key: string; kind: "image" | "fichier"; title: string; file: File; preview?: string };

/** Types de documents acceptés (le même filtre que l'espace de stockage). */
export const ACCEPT = [
  "image/*",
  ".pdf",
  ".xls,.xlsx,.csv,.ods",
  ".doc,.docx,.odt",
  ".ppt,.pptx,.odp",
  ".txt",
].join(",");

const MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  odt: "application/vnd.oasis.opendocument.text",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odp: "application/vnd.oasis.opendocument.presentation",
  txt: "text/plain",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
};

const ext = (name: string) => (name.split(".").pop() ?? "").toLowerCase();

/** Type MIME fiable : certains navigateurs envoient un type vide pour les fichiers Office. */
export function mimeOf(file: File) {
  return file.type || MIME_BY_EXT[ext(file.name)] || "";
}

export function isAccepted(file: File) {
  return Object.values(MIME_BY_EXT).includes(mimeOf(file));
}

export const isImage = (mime?: string | null) => !!mime && mime.startsWith("image/");

/** Petite étiquette lisible pour un document : PDF, Excel, Word… */
export function fileLabel(mime?: string | null, name = "") {
  const e = ext(name);
  if (mime === "application/pdf" || e === "pdf") return "PDF";
  if (/sheet|excel|csv/.test(mime ?? "") || ["xls", "xlsx", "csv", "ods"].includes(e)) return "Excel";
  if (/word|opendocument\.text/.test(mime ?? "") || ["doc", "docx", "odt"].includes(e)) return "Word";
  if (/presentation|powerpoint/.test(mime ?? "") || ["ppt", "pptx", "odp"].includes(e)) return "Diapos";
  if (isImage(mime)) return "Image";
  return "Fichier";
}

export function sizeLabel(bytes?: number | null) {
  if (!bytes && bytes !== 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`;
}

/** Nom lisible d'un lien : on reconnaît les services courants. */
export function linkLabel(url: string) {
  try {
    const u = new URL(url);
    const h = u.hostname.replace(/^www\./, "");
    if (h === "docs.google.com") {
      if (u.pathname.startsWith("/spreadsheets")) return "Google Sheets";
      if (u.pathname.startsWith("/presentation")) return "Google Slides";
      if (u.pathname.startsWith("/forms")) return "Google Forms";
      return "Google Docs";
    }
    if (h === "drive.google.com") return u.pathname.includes("/folders/") ? "Dossier Google Drive" : "Fichier Google Drive";
    if (h.endsWith("canva.com")) return "Canva";
    if (h.endsWith("figma.com")) return "Figma";
    if (h.endsWith("notion.so") || h.endsWith("notion.site")) return "Notion";
    if (h.endsWith("sharepoint.com") || h.endsWith("onedrive.live.com") || h === "1drv.ms") return "OneDrive";
    if (h.endsWith("dropbox.com")) return "Dropbox";
    if (h.endsWith("youtube.com") || h === "youtu.be") return "YouTube";
    if (h.endsWith("github.com")) return "GitHub";
    return h;
  } catch {
    return "Lien";
  }
}

/** Ajoute https:// si besoin ; renvoie null si ce n'est pas une adresse web. */
export function normalizeUrl(raw: string) {
  const t = raw.trim();
  if (!t) return null;
  const withProto = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withProto);
    if (!u.hostname.includes(".")) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * Réduit une photo avant l'envoi (1600 px au plus, WebP) : une photo de téléphone
 * de 4 Mo passe à quelques centaines de Ko. Les GIF et petites images restent tels quels.
 */
export async function compressImage(file: File): Promise<File> {
  const type = mimeOf(file);
  if (type === "image/gif" || file.size < 250 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, "image/webp", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".webp", { type: "image/webp" });
  } catch {
    // Format que le navigateur ne sait pas lire (HEIC sur ordinateur, par exemple) : on envoie l'original.
    return file;
  }
}

/** Nom de fichier sûr pour le stockage (sans accents ni caractères spéciaux). */
export function safeName(name: string) {
  const base = name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-+/g, "-");
  return base.slice(-80) || "fichier";
}

/** Prépare des fichiers choisis ou collés : vérifie le type et la taille, compresse les images. */
export async function toDrafts(files: File[]): Promise<{ drafts: Draft[]; refused: string[] }> {
  const drafts: Draft[] = [];
  const refused: string[] = [];
  for (const raw of files) {
    if (!isAccepted(raw)) {
      refused.push(`${raw.name || "Fichier"} : type non accepté (images, PDF, Excel, Word, diapos)`);
      continue;
    }
    const image = isImage(mimeOf(raw));
    const file = image ? await compressImage(raw) : raw;
    if (file.size > MAX_FILE_BYTES) {
      refused.push(`${raw.name} : plus de 10 Mo`);
      continue;
    }
    const title = raw.name && raw.name !== "image.png" ? raw.name : `Capture ${new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
    drafts.push({
      key: crypto.randomUUID(),
      kind: image ? "image" : "fichier",
      title: title.slice(0, 120),
      file,
      preview: image ? URL.createObjectURL(file) : undefined,
    });
  }
  return { drafts, refused };
}

/** Envoie une ressource préparée sur une mission. Renvoie un message d'erreur, ou null. */
export async function saveDraft(supabase: any, missionId: string, d: Draft): Promise<string | null> {
  if (d.kind === "lien") {
    const { error } = await supabase.from("mission_resources").insert({ mission_id: missionId, kind: "lien", title: d.title.slice(0, 120), url: d.url });
    return error?.message ?? null;
  }
  const path = `${missionId}/${Date.now()}-${safeName(d.file.name)}`;
  const mime = mimeOf(d.file);
  const up = await supabase.storage.from("ressources").upload(path, d.file, { contentType: mime, upsert: false });
  if (up.error) return `${d.title} : ${up.error.message}`;
  const { error } = await supabase
    .from("mission_resources")
    .insert({ mission_id: missionId, kind: d.kind, title: d.title.slice(0, 120), file_path: path, mime, size_bytes: d.file.size });
  if (error) {
    await supabase.storage.from("ressources").remove([path]);
    return `${d.title} : ${error.message}`;
  }
  return null;
}
