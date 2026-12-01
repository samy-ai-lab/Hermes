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
export function PushSetup() {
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
      setError(e?.message ?? "Activation impossible.");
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

  if (state === "loading" || state === "enabled" || hidden) return null;

  return (
    <div className="relative rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <button onClick={hide} className="absolute right-3 top-2 text-amber-700/60" aria-label="Masquer">
        ✕
      </button>
      {state === "ios-install" && (
        <>
          <p className="font-semibold">📲 Installe Hermes sur ton iPhone</p>
          <p className="mt-1 text-sm">
            Pour recevoir les notifications : dans Safari, touche <strong>Partager</strong> (le carré avec la flèche), puis{" "}
            <strong>« Sur l'écran d'accueil »</strong>. Ouvre ensuite Hermes depuis l'icône et reviens ici.
          </p>
        </>
      )}
      {state === "ask" && (
        <>
          <p className="font-semibold">🔔 Active les notifications</p>
          <p className="mt-1 text-sm">Pour être prévenu·e des nouvelles missions et des échéances, même appli fermée.</p>
          <button
            onClick={enable}
            disabled={busy}
            className="mt-3 h-10 rounded-xl bg-amber-500 px-4 text-sm font-semibold text-white disabled:opacity-60"
          >
            {busy ? "Activation…" : "Activer les notifications"}
          </button>
        </>
      )}
      {state === "denied" && (
        <>
          <p className="font-semibold">🔕 Notifications bloquées</p>
          <p className="mt-1 text-sm">Autorise Hermes dans les réglages de notifications de ton téléphone ou de ton navigateur.</p>
        </>
      )}
      {state === "unsupported" && (
        <>
          <p className="font-semibold">Notifications indisponibles sur ce navigateur</p>
          <p className="mt-1 text-sm">Sur Android, utilise Chrome. Sur iPhone, installe Hermes sur l'écran d'accueil depuis Safari.</p>
        </>
      )}
      {error && <p className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
    </div>
  );
}
