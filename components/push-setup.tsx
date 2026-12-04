"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Enregistre le service worker sur toutes les pages. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}

type State = "loading" | "unsupported" | "ios-install" | "ask" | "denied" | "enabled";

/** Carte d'accueil : installer l'appli puis activer les notifications. */
export function PushSetup({ inSettings = false }: { inSettings?: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        if (localStorage.getItem("hermes-push-hidden") === "1") setHidden(true);
      } catch {}
      const ua = navigator.userAgent;
      const isIOS = /iPhone|iPad|iPod/.test(ua) || (ua.includes("Mac") && "ontouchend" in document);
      const standalone =
        window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

      if (isIOS && !standalone) return setState("ios-install");
      if (!supported) return setState("unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.getSubscription();
      setState(sub && Notification.permission === "granted" ? "enabled" : "ask");
    })().catch(() => setState("unsupported"));
  }, []);

  async function enable() {
    setBusy(true);
    setError(null);
    try {
      const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!key) throw new Error("Notifications pas encore configurées sur le serveur.");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "ask");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(key),
        });
      }
      const json: any = sub.toJSON();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Session expirée, reconnecte-toi.");
      await supabase.from("push_subscriptions").delete().eq("endpoint", json.endpoint);
      const { error } = await supabase.from("push_subscriptions").insert({
        user_id: user.id,
        endpoint: json.endpoint,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
        user_agent: navigator.userAgent.slice(0, 200),
      });
      if (error) throw new Error(error.message);
      setState("enabled");
    } catch (e: any) {
      setError(e?.message ?? "Les notifications n'ont pas pu être activées.");
    } finally {
      setBusy(false);
    }
  }

  function hide() {
    setHidden(true);
    try {
      localStorage.setItem("hermes-push-hidden", "1");
    } catch {}
  }

  if (state === "loading") return null;
  if (!inSettings && (state === "enabled" || hidden)) return null;

  const text: Record<Exclude<State, "loading">, { title: string; body: string }> = {
    "ios-install": {
      title: "Installe Hermes sur ton iPhone",
      body: "Pour recevoir les notifications : dans Safari, touche Partager (le carré avec la flèche), puis « Sur l'écran d'accueil ». Ouvre ensuite Hermes depuis l'icône.",
    },
    ask: { title: "Active les notifications", body: "Pour être prévenu des nouvelles missions et des échéances, même appli fermée." },
    denied: { title: "Notifications bloquées", body: "Autorise Hermes dans les réglages de notifications de ton téléphone ou de ton navigateur." },
    unsupported: { title: "Notifications indisponibles ici", body: "Sur Android, utilise Chrome. Sur iPhone, installe Hermes sur l'écran d'accueil depuis Safari." },
    enabled: { title: "Notifications activées sur cet appareil", body: "Tu les reçois même quand l'appli est fermée." },
  };
  const t = text[state];

  return (
    <div className={inSettings ? "flex flex-col gap-2" : "relative flex flex-col gap-2 rounded-md border-l-4 border-accent bg-white p-4 pr-12 shadow-card"}>
      {!inSettings && (
        <button type="button" onClick={hide} className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center text-[13px] font-semibold text-muted underline" aria-label="Masquer ce message">
          Masquer
        </button>
      )}
      <p className="text-[16px] font-bold">{t.title}</p>
      <p className="text-[14px] text-muted">{t.body}</p>
      {state === "ask" && (
        <button type="button" onClick={enable} disabled={busy} className="mt-1 min-h-11 self-start rounded-md bg-ink px-4 text-[15px] font-bold text-white hover:bg-ink-2 disabled:opacity-60">
          {busy ? "Activation…" : "Activer les notifications"}
        </button>
      )}
      {error && <p role="alert" className="text-[14px] font-semibold text-late">{error}</p>}
    </div>
  );
}
