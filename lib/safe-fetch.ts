import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Récupère un calendrier donné par un utilisateur sans pouvoir viser le réseau interne :
// https seulement, adresses privées refusées (y compris après redirection), 8 s et 2 Mo au maximum.

const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;

function isPrivate(ip: string) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224
    );
  }
  const x = ip.toLowerCase();
  if (x.startsWith("::ffff:")) return isPrivate(x.slice(7));
  return x === "::" || x === "::1" || x.startsWith("fc") || x.startsWith("fd") || x.startsWith("fe8") || x.startsWith("fe9") || x.startsWith("fea") || x.startsWith("feb") || x.startsWith("ff");
}

async function checkHost(url: URL) {
  if (url.protocol !== "https:") throw new Error("seules les adresses https sont acceptées");
  if (url.username || url.password) throw new Error("adresse invalide");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new Error("adresse non autorisée");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (addrs.length === 0 || addrs.some((a) => isPrivate(a.address))) throw new Error("adresse non autorisée");
}

export function normalizeCalendarUrl(raw: string) {
  return raw.trim().replace(/^webcal:\/\//i, "https://");
}

export async function fetchCalendar(raw: string): Promise<string> {
  let url = new URL(normalizeCalendarUrl(raw));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await checkHost(url);
      const res = await fetch(url, { redirect: "manual", signal: controller.signal, headers: { Accept: "text/calendar, text/plain, */*", "User-Agent": "Hermes-Calendar/1.0" } });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) throw new Error("redirection invalide");
        url = new URL(loc, url);
        continue;
      }
      if (!res.ok) throw new Error(`le serveur du calendrier répond ${res.status}`);
      const len = Number(res.headers.get("content-length") ?? 0);
      if (len > MAX_BYTES) throw new Error("calendrier trop lourd (2 Mo au maximum)");
      const reader = res.body?.getReader();
      if (!reader) return "";
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) {
          controller.abort();
          throw new Error("calendrier trop lourd (2 Mo au maximum)");
        }
        chunks.push(value);
      }
      const text = new TextDecoder("utf-8").decode(Buffer.concat(chunks.map((c) => Buffer.from(c))));
      if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("ce lien ne renvoie pas un calendrier iCal");
      return text;
    }
    throw new Error("trop de redirections");
  } catch (e: any) {
    if (e?.name === "AbortError") throw new Error("le calendrier met trop de temps à répondre");
    if (e?.code === "ENOTFOUND") throw new Error("adresse introuvable");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
