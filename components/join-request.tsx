"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button, ErrorText, Field, inputClass } from "@/components/ui";
import { longDay } from "@/lib/format";

/**
 * Demande d'adhésion discrète : la liste des assos n'est jamais montrée
 * (certaines assos ne veulent pas être visibles). La personne écrit dans quelle
 * asso elle est ; un super admin l'ajoute à la bonne asso, ou la crée.
 */
export function JoinRequest({ email, collapsed = false }: { email: string; collapsed?: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [open, setOpen] = useState(!collapsed);
  const [request, setRequest] = useState<any>(null);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const { data: req } = await supabase.from("join_requests").select("*").maybeSingle();
    setRequest(req ?? null);
    if (req) setMessage(req.message ?? "");
  }

  useEffect(() => {
    load();
  }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (message.trim().length < 2) return setError("Écris dans quelle asso tu es pour que l'administrateur puisse t'ajouter.");
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc("request_join", { p_org: null, p_message: message.trim() });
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

  if (request && !editing)
    return (
      <div className="flex flex-col gap-2 rounded-md border-l-4 border-brand bg-white p-5 shadow-card">
        <p className="text-[16px] font-bold">Demande envoyée le {longDay(request.created_at)}</p>
        {request.message && <p className="text-[15px]">« {request.message} »</p>}
        <p className="text-[15px] text-muted">Un administrateur va t'ajouter à ton asso. Tu recevras une notification.</p>
        <Button variant="link" className="self-start" onClick={() => setEditing(true)}>
          Modifier mon message
        </Button>
      </div>
    );

  return (
    <form onSubmit={send} className="flex flex-col gap-3.5 rounded-md bg-white p-5 shadow-card">
      <div>
        <p className="text-[16px] font-bold">Rejoindre ton asso</p>
        <p className="mt-1 text-[14px] text-muted">
          Ton compte est créé. Écris dans quelle asso tu es : un administrateur vérifiera et t'y ajoutera. Si quelqu'un t'invite avec l'adresse {email}, tu seras
          ajouté automatiquement.
        </p>
      </div>
      <Field label="Ton asso, et ton pôle si tu le connais">
        <textarea
          className={inputClass + " min-h-[96px] py-3"}
          value={message}
          maxLength={500}
          required
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Ex. : Numéris, pôle com, promo I2"
        />
      </Field>
      <ErrorText error={error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? "Envoi…" : request ? "Mettre à jour ma demande" : "Envoyer ma demande"}
        </Button>
        {editing && (
          <Button variant="link" type="button" onClick={() => setEditing(false)}>
            Annuler
          </Button>
        )}
      </div>
    </form>
  );
}
