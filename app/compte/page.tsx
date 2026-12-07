"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/providers";
import { PushSetup } from "@/components/push-setup";
import { WorkStudy } from "@/components/work-study";
import { Avatar, Button, Card, ConfirmSheet, ErrorText, Field, Loading, Switch, inputClass } from "@/components/ui";
import { ROLE_LABEL, formatDateTime, personName } from "@/lib/format";

export default function Compte() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const toast = useToast();
  const [me, setMe] = useState<any>(null);
  const [orgs, setOrgs] = useState<any[]>([]);
  const [feeds, setFeeds] = useState<any[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const [prefs, setPrefs] = useState({ missions: true, reminders: true, events: true, incognito: false });
  const [label, setLabel] = useState("Emploi du temps ISEP");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<any>(null);
  const [name, setName] = useState("");

  const loadFeeds = useCallback(async () => {
    const { data } = await supabase.from("calendar_feeds").select("*").order("created_at");
    setFeeds(data ?? []);
  }, [supabase]);

  useEffect(() => {
    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return router.replace("/login");
      const [p, m, t, n] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", user.id).single(),
        supabase.from("org_members").select("role, organizations(id, name, color)").eq("user_id", user.id),
        supabase.from("calendar_tokens").select("token").eq("user_id", user.id).maybeSingle(),
        supabase.from("notification_prefs").select("*").eq("user_id", user.id).maybeSingle(),
      ]);
      setMe(p.data);
      setName(p.data?.full_name ?? "");
      setOrgs((m.data ?? []).filter((x: any) => x.organizations));
      setToken(t.data?.token ?? null);
      if (n.data) setPrefs({ missions: n.data.missions, reminders: n.data.reminders, events: n.data.events, incognito: !!n.data.incognito });
      await loadFeeds();
    })();
  }, [supabase, router, loadFeeds]);

  if (!me) return <Loading />;

  async function addFeed(e: React.FormEvent) {
    e.preventDefault();
    const clean = url.trim().replace(/^webcal:\/\//i, "https://");
    if (!/^https:\/\//i.test(clean)) return setError("Colle l'adresse complète du calendrier : elle commence par https:// ou webcal://.");
    if (feeds.length >= 5) return setError("5 calendriers au maximum.");
    setBusy(true);
    setError(null);
    const { error } = await supabase.from("calendar_feeds").insert({ user_id: me.id, label: label.trim() || "Mon calendrier", url: clean });
    if (error) {
      setBusy(false);
      return setError(error.message);
    }
    const res = await fetch("/api/calendar/sync", { method: "POST" });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    setUrl("");
    await loadFeeds();
    if (!res.ok || json.errors > 0) toast("Calendrier ajouté, mais la lecture a échoué. Vérifie l'adresse.", "error");
    else toast(`Calendrier ajouté : ${json.events ?? 0} créneaux importés`);
  }

  async function syncNow() {
    setBusy(true);
    const res = await fetch("/api/calendar/sync", { method: "POST" });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    await loadFeeds();
    toast(res.ok ? `Calendriers à jour : ${json.events ?? 0} créneaux` : json.error ?? "La mise à jour a échoué", res.ok ? "ok" : "error");
  }

  async function removeFeed() {
    const { error } = await supabase.from("calendar_feeds").delete().eq("id", removing.id);
    setRemoving(null);
    if (error) return toast(error.message, "error");
    toast("Calendrier retiré");
    loadFeeds();
  }

  async function makeToken() {
    const { data, error } = await supabase.from("calendar_tokens").upsert({ user_id: me.id }, { onConflict: "user_id" }).select("token").single();
    if (error) return toast(error.message, "error");
    setToken(data.token);
  }

  async function resetToken() {
    await supabase.from("calendar_tokens").delete().eq("user_id", me.id);
    setToken(null);
    await makeToken();
    toast("Nouveau lien créé. L'ancien ne marche plus.");
  }

  async function setPref(key: keyof typeof prefs, value: boolean) {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    const { error } = await supabase.from("notification_prefs").upsert({ user_id: me.id, ...next }, { onConflict: "user_id" });
    if (error) toast(error.message, "error");
  }

  async function saveName() {
    const { error } = await supabase.rpc("set_my_name", { p_full_name: name.trim() });
    if (error) return toast(error.message, "error");
    setMe({ ...me, full_name: name.trim() });
    toast("Nom enregistré");
  }

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const exportUrl = token && typeof window !== "undefined" ? `${window.location.origin}/api/calendar/feed/${token}.ics` : "";

  return (
    <main className="min-h-dvh bg-paper">
      <header className="rounded-b-[32px] bg-ink px-5 pb-6 pt-[max(env(safe-area-inset-top),1rem)] text-white">
        <div className="mx-auto max-w-2xl">
          <button type="button" onClick={() => history.back()} className="flex min-h-11 items-center text-[15px] font-semibold text-ink-muted hover:text-white">
            Retour
          </button>
          <div className="mt-2 flex items-center gap-4">
            <Avatar person={me} size={56} inverted />
            <div className="min-w-0">
              <h1 className="font-display text-[34px] leading-none">{personName(me)}</h1>
              <p className="mt-1 truncate text-[15px] text-ink-muted">{me.email}</p>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-2xl flex-col gap-4 px-5 py-5">
        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-[17px] font-bold">Mes assos</h2>
          {orgs.length === 0 && <p className="text-[14px] text-muted">Tu n'es dans aucune asso pour l'instant.</p>}
          {orgs.map((m) => (
            <Link key={m.organizations.id} href={`/org/${m.organizations.id}`} className="flex min-h-12 items-center gap-3 border-t border-rule first:border-t-0">
              <span aria-hidden="true" className="h-7 w-1.5 rounded-full" style={{ background: m.organizations.color }} />
              <span className="flex-1 text-[16px] font-bold">{m.organizations.name}</span>
              <span className="text-[14px] text-muted">{ROLE_LABEL[m.role] ?? m.role}</span>
            </Link>
          ))}
          {me.name_locked ? (
            <p className="border-t border-rule pt-3 text-[14px] text-muted">
              Ton nom officiel, <strong className="text-ink">{me.full_name}</strong>, a été fixé par un administrateur. Demande-lui si tu veux le changer.
            </p>
          ) : (
            <div className="flex gap-2 border-t border-rule pt-3">
              <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} aria-label="Ton nom" />
              <Button variant="secondary" disabled={!name.trim() || name.trim() === me.full_name} onClick={saveName}>
                Renommer
              </Button>
            </div>
          )}
        </Card>

        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-[17px] font-bold">Mon emploi du temps</h2>
          <p className="text-[14px] text-muted">
            Colle le lien iCal de ton emploi du temps (HyperPlanning, Google Agenda, iCloud…). Tes cours apparaissent dans « Ma semaine ». Le bureau et tes respos
            voient seulement si tu es disponible ou occupé, jamais le détail.
          </p>
          {feeds.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center gap-2 border-t border-rule pt-3">
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-bold">{f.label}</p>
                <p className={f.last_error ? "text-[13px] font-semibold text-late" : "text-[13px] text-muted"}>
                  {f.last_error ? `Lecture impossible : ${f.last_error}` : f.last_synced_at ? `Mis à jour ${formatDateTime(f.last_synced_at).toLowerCase()}` : "Pas encore lu"}
                </p>
              </div>
              <Button variant="link" className="text-late decoration-late" onClick={() => setRemoving(f)}>
                Retirer
              </Button>
            </div>
          ))}
          {feeds.length > 0 && (
            <Button variant="secondary" className="self-start" disabled={busy} onClick={syncNow}>
              {busy ? "Mise à jour…" : "Mettre à jour maintenant"}
            </Button>
          )}
          {feeds.length < 5 && (
            <form onSubmit={addFeed} className="flex flex-col gap-3 rounded-md bg-paper p-3.5">
              <Field label="Nom">
                <input className={inputClass} value={label} onChange={(e) => setLabel(e.target.value)} />
              </Field>
              <Field label="Lien du calendrier" hint="Sur HyperPlanning : icône de calendrier, puis « Exporter » et copier le lien.">
                <input className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… ou webcal://…" inputMode="url" />
              </Field>
              <ErrorText error={error} />
              <Button type="submit" disabled={busy || !url.trim()} className="self-start">
                {busy ? "Lecture du calendrier…" : "Ajouter le calendrier"}
              </Button>
            </form>
          )}
          <WorkStudy />
        </Card>

        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-[17px] font-bold">Mes échéances dans mon agenda</h2>
          <p className="text-[14px] text-muted">
            Abonne ton agenda (iPhone, Google, Outlook) à ce lien : les échéances de tes missions et les événements acceptés y apparaissent. Garde-le pour toi.
          </p>
          {token ? (
            <>
              <input className={inputClass} readOnly value={exportUrl} aria-label="Lien d'abonnement" onFocus={(e) => e.currentTarget.select()} />
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(exportUrl);
                      toast("Lien copié");
                    } catch {
                      toast("Copie impossible : sélectionne le lien à la main.", "error");
                    }
                  }}
                >
                  Copier le lien
                </Button>
                <a href={exportUrl.replace(/^https?:\/\//, "webcal://")} className="inline-flex min-h-11 items-center rounded-md border-2 border-ink px-4 text-[15px] font-bold hover:bg-paper">
                  Ouvrir dans mon agenda
                </a>
                <Button variant="link" onClick={resetToken}>
                  Créer un nouveau lien
                </Button>
              </div>
            </>
          ) : (
            <Button className="self-start" onClick={makeToken}>
              Créer mon lien d'abonnement
            </Button>
          )}
        </Card>

        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-[17px] font-bold">Notifications</h2>
          <PushSetup inSettings />
          <div className="flex flex-col gap-1 border-t border-rule pt-3">
            <Switch checked={prefs.missions} onChange={(v) => setPref("missions", v)} label="Missions : confiées, rendues, validées, corrections" />
            <Switch checked={prefs.reminders} onChange={(v) => setPref("reminders", v)} label="Rappels d'échéance et retards" />
            <Switch checked={prefs.events} onChange={(v) => setPref("events", v)} label="Annonces, sondages et invitations aux événements" />
          </div>
          <div className="flex flex-col gap-1 border-t border-rule pt-3">
            <Switch checked={prefs.incognito} onChange={(v) => setPref("incognito", v)} label="Mode incognito" />
            <p className="text-[13px] text-muted">
              {prefs.incognito
                ? "Activé : sur ton téléphone, tu vois seulement « Nouvelle mission » ou « Rappel », avec une pastille de la couleur de l'asso. Ni le titre, ni le nom de l'asso."
                : "Masque le titre des missions et le nom des assos dans les notifications du téléphone (pratique pour les listes ou les projets confidentiels)."}
            </p>
          </div>
          <p className="text-[13px] text-muted">Ces réglages concernent les notifications sur ton téléphone. Tout reste visible dans la cloche, une fois connecté.</p>
        </Card>

        <Button variant="secondary" onClick={logout} className="self-start">
          Se déconnecter
        </Button>
      </div>

      <ConfirmSheet
        open={!!removing}
        title="Retirer ce calendrier ?"
        message="Ses cours disparaîtront de ta semaine. Tu pourras le rajouter plus tard."
        confirmLabel="Retirer le calendrier"
        danger
        onClose={() => setRemoving(null)}
        onConfirm={removeFeed}
      />
    </main>
  );
}
