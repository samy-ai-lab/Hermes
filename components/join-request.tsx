"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button, ErrorText, Field, inputClass } from "@/components/ui";
import { longDay } from "@/lib/format";

/** Demande d'adhésion : la personne choisit l'asso qu'elle veut rejoindre, un super admin l'y ajoute. */
export function JoinRequest({ email, collapsed = false }: { email: string; collapsed?: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [open, setOpen] = useState(!collapsed);
  const [orgs, setOrgs] = useState<{ id: string; name: string; color: string }[]>([]);
  const [request, setRequest] = useState<any>(null);
  const [org, setOrg] = useState("");
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const [{ data: list }, { data: req }] = await Promise.all([supabase.rpc("list_orgs_public"), supabase.from("join_requests").select("*").maybeSingle()]);
    setOrgs(list ?? []);
    setRequest(req ?? null);
    if (req) {
      setOrg(req.org_id ?? "");
      setMessage(req.message ?? "");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc("request_join", { p_org: org || null, p_message: message || null });
    setBusy(false);
    if (error) return setError(error.message);
    setEditing(false);
    load();
  }

  if (!open)
    return (
      <Button variant="link" className="self-start" onClick={() => setOpen(true)}>
        Demander à rejoindre une autre asso
      </Button>
    );

  const orgName = orgs.find((o) => o.id === request?.org_id)?.name;

  if (request && !editing)
    return (
      <div className="flex flex-col gap-2 rounded-md border-l-4 border-brand bg-white p-5 shadow-card">
        <p className="text-[16px] font-bold">Demande envoyée</p>
        <p className="text-[15px] text-muted">
          {orgName ? `Tu as demandé à rejoindre ${orgName}` : "Tu n'as pas choisi d'asso"} le {longDay(request.created_at)}. Un administrateur va t'ajouter ; tu
          recevras une notification.
        </p>
        <Button variant="link" className="self-start" onClick={() => setEditing(true)}>
          Modifier ma demande
        </Button>
      </div>
    );

  return (
    <form onSubmit={send} className="flex flex-col gap-3.5 rounded-md bg-white p-5 shadow-card">
      <div>
        <p className="text-[16px] font-bold">Rejoindre une asso</p>
        <p className="mt-1 text-[14px] text-muted">
          Ton compte est créé. Choisis l'asso que tu veux rejoindre : un administrateur t'y ajoutera. Si quelqu'un t'invite avec l'adresse {email}, tu seras ajouté
          automatiquement.
        </p>
      </div>
      <Field label="Asso">
        <select className={inputClass} value={org} onChange={(e) => setOrg(e.target.value)}>
          <option value="">Je ne sais pas encore</option>
          {orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Un mot pour l'administrateur (facultatif)">
        <input className={inputClass} value={message} maxLength={500} onChange={(e) => setMessage(e.target.value)} placeholder="Pôle qui t'intéresse, promo…" />
      </Field>
      <ErrorText error={error} />
      <Button type="submit" disabled={busy} className="self-start">
        {busy ? "Envoi…" : request ? "Mettre à jour ma demande" : "Envoyer ma demande"}
      </Button>
    </form>
  );
}
