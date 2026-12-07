"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { NotifLevelPicker } from "@/components/notif-level";
import { NameSheet } from "@/components/name-sheet";
import { useOrg } from "@/lib/org-context";
import { useToast } from "@/components/providers";
import { PageBody, PageHeader } from "@/components/page-header";
import { Avatar, Button, Card, ConfirmSheet, Empty, ErrorText, Field, Switch, cn, inputClass } from "@/components/ui";
import { PALETTE, ROLE_LABEL, colorName, personName, plural } from "@/lib/format";

type Run = (fn: () => PromiseLike<{ error: any }>, ok?: string) => Promise<boolean>;

export default function Settings() {
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(o.org.name);
  const [color, setColor] = useState(o.org.color);
  const [newPole, setNewPole] = useState("");
  const [renaming, setRenaming] = useState<any>(null);
  const [newPoleColor, setNewPoleColor] = useState(PALETTE[o.poles.length % PALETTE.length]);
  const [invEmail, setInvEmail] = useState("");
  const [invRole, setInvRole] = useState("membre");
  const [invPole, setInvPole] = useState("");
  const [invPoleRole, setInvPoleRole] = useState("membre");
  const [pending, setPending] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<null | { title: string; message: string; label: string; action: () => PromiseLike<{ error: any }>; ok: string }>(null);

  const loadPending = useCallback(async () => {
    const { data } = await supabase.from("invitations").select("*").eq("org_id", o.org.id).is("accepted_at", null).order("created_at", { ascending: false });
    // Une même adresse invitée deux fois n'apparaît qu'une fois.
    const seen = new Set<string>();
    setPending((data ?? []).filter((x: any) => !seen.has(x.email) && seen.add(x.email)));
  }, [o.org.id, supabase]);

  useEffect(() => {
    loadPending();
  }, [loadPending]);

  if (!o.isPresident)
    return (
      <PageBody className="pt-6">
        <Empty>Seul le président ou la présidente de l'asso a accès aux réglages.</Empty>
      </PageBody>
    );

  const run: Run = async (fn, ok) => {
    setBusy(true);
    setError(null);
    const { error } = await fn();
    setBusy(false);
    if (error) {
      setError(error.message);
      toast(error.message, "error");
      return false;
    }
    await o.reload();
    await loadPending();
    if (ok) toast(ok);
    return true;
  };

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId: o.org.id, email: invEmail.trim(), role: invRole, poleId: invPole || null, poleRole: invPoleRole }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(json.error ?? "L'invitation n'a pas pu être enregistrée.");
    const who = invEmail.trim();
    setInvEmail("");
    await o.reload();
    await loadPending();
    if (json.status === "added") toast(`${who} avait déjà un compte : ajouté·e directement`);
    else if (json.emailSent) toast(`Invitation envoyée par e-mail à ${who}`);
    else toast(`Invitation enregistrée, mais l'e-mail n'est pas parti (${json.emailError ?? "erreur"}). Envoie-lui le lien de l'appli.`, "error");
  }

  async function resend(email: string) {
    const res = await fetch("/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "resend", orgId: o.org.id, email }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.emailSent) return toast(json.error ?? json.emailError ?? "L'e-mail n'est pas parti", "error");
    toast(json.kind === "code" ? `Code de connexion renvoyé à ${email}` : `Invitation renvoyée à ${email}`);
  }

  const askRemoveMember = (m: any) =>
    setConfirm({
      title: `Retirer ${personName(m.profiles)} ?`,
      message: "La personne n'aura plus accès à l'asso. Ses missions en cours restent, sans elle : pense à les réattribuer.",
      label: "Retirer de l'asso",
      ok: `${personName(m.profiles)} a été retiré·e de l'asso`,
      action: async () => {
        const poleIds = o.poles.map((p) => p.id);
        if (poleIds.length) await supabase.from("pole_members").delete().eq("user_id", m.user_id).in("pole_id", poleIds);
        return supabase.from("org_members").delete().eq("id", m.id);
      },
    });

  const askRemovePole = (p: any) => {
    const missions = o.missions.filter((m) => m.pole_id === p.id).length;
    setConfirm({
      title: `Supprimer le pôle ${p.name} ?`,
      message: missions
        ? `${plural(missions, "mission est rattachée", "missions sont rattachées")} à ce pôle. Elles ne seront plus liées à aucun pôle. Les membres restent dans l'asso.`
        : "Les membres du pôle restent dans l'asso.",
      label: "Supprimer le pôle",
      ok: `Pôle ${p.name} supprimé`,
      action: () => supabase.from("poles").delete().eq("id", p.id),
    });
  };

  return (
    <>
      <PageHeader title="Réglages" subtitle={o.org.name} />
      <PageBody className="lg:max-w-3xl">
        <ErrorText error={error} />

        <Card className="flex flex-col gap-3.5 p-5">
          <h2 className="text-[17px] font-bold">L'asso</h2>
          <Field label="Nom">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <ColorPicker label="Couleur de l'asso" value={color} onChange={setColor} />
          <Button
            disabled={busy || !name.trim()}
            className="self-start"
            onClick={() => run(() => supabase.from("organizations").update({ name: name.trim(), color }).eq("id", o.org.id), "Asso enregistrée")}
          >
            Enregistrer
          </Button>
        </Card>

        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-[17px] font-bold">Notifications de l'asso</h2>
          <NotifLevelPicker orgId={o.org.id} value={o.org.notif_level} onSaved={() => o.reload()} />
        </Card>

        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-[17px] font-bold">Découpage par IA</h2>
          <Switch
            checked={!!o.org.ai_enabled}
            label="Proposer un découpage des missions de pôle en sous-missions"
            onChange={(v) => run(() => supabase.from("organizations").update({ ai_enabled: v }).eq("id", o.org.id), v ? "Découpage par IA activé" : "Découpage par IA désactivé")}
          />
          <p className="text-[13px] text-muted">
            Les respos voient un bouton « Proposer un découpage ». Le titre et la description de la mission sont envoyés au service d'IA. Rien n'est créé sans
            leur confirmation. Limite : 20 propositions par jour pour l'asso.
          </p>
        </Card>

        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-[17px] font-bold">Pôles</h2>
          {o.poles.length === 0 && <p className="text-[14px] text-muted">Crée tes pôles : Créa, Com, Partenariats, Événementiel…</p>}
          <ul className="flex flex-col">
            {o.poles.map((p) => (
              <PoleRow key={p.id} pole={p} onRun={run} onDelete={() => askRemovePole(p)} />
            ))}
          </ul>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newPole.trim()) return;
              if (await run(() => supabase.from("poles").insert({ org_id: o.org.id, name: newPole.trim(), color: newPoleColor, position: o.poles.length }), `Pôle ${newPole.trim()} créé`)) {
                setNewPole("");
                setNewPoleColor(PALETTE[(o.poles.length + 1) % PALETTE.length]);
              }
            }}
            className="flex flex-col gap-3 rounded-md bg-paper p-3.5"
          >
            <div className="flex gap-2">
              <input className={inputClass} placeholder="Nom du nouveau pôle" value={newPole} onChange={(e) => setNewPole(e.target.value)} aria-label="Nom du nouveau pôle" />
              <Button type="submit" disabled={busy || !newPole.trim()}>
                Créer le pôle
              </Button>
            </div>
            <ColorPicker label="Couleur du pôle" value={newPoleColor} onChange={setNewPoleColor} />
          </form>
        </Card>

        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-[17px] font-bold">Inviter quelqu'un</h2>
          <p className="text-[14px] text-muted">La personne reçoit un e-mail pour créer son compte. Elle rejoint l'asso dès sa première connexion. Si elle a déjà un compte, elle est ajoutée tout de suite.</p>
          <form onSubmit={invite} className="flex flex-col gap-3">
            <Field label="Adresse e-mail">
              <input type="email" required className={inputClass} placeholder="prenom.nom@eleve.isep.fr" value={invEmail} onChange={(e) => setInvEmail(e.target.value)} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Rôle dans l'asso">
                <select className={inputClass} value={invRole} onChange={(e) => setInvRole(e.target.value)}>
                  <option value="membre">Membre</option>
                  <option value="bureau">Bureau</option>
                  {o.isSuper && <option value="president">Président·e</option>}
                </select>
              </Field>
              <Field label="Pôle">
                <select className={inputClass} value={invPole} onChange={(e) => setInvPole(e.target.value)}>
                  <option value="">Aucun</option>
                  {o.poles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Rôle dans le pôle">
                <select className={inputClass} value={invPoleRole} onChange={(e) => setInvPoleRole(e.target.value)} disabled={!invPole}>
                  <option value="membre">Membre</option>
                  <option value="respo">Respo</option>
                </select>
              </Field>
            </div>
            <Button type="submit" disabled={busy || !invEmail.trim()} className="self-start">
              {busy ? "Envoi…" : "Envoyer l'invitation"}
            </Button>
          </form>
          {pending.length > 0 && (
            <div className="flex flex-col gap-1 border-t border-rule pt-3">
              <p className="text-[13px] font-semibold text-muted">Invitations en attente de première connexion</p>
              {pending.map((inv) => (
                <div key={inv.id} className="flex min-h-11 items-center gap-2 text-[14px]">
                  <span className="min-w-0 flex-1 truncate font-semibold">{inv.email}</span>
                  <span className="text-[13px] text-muted">
                    {ROLE_LABEL[inv.org_role]}
                    {inv.pole_id && `, ${o.poles.find((p) => p.id === inv.pole_id)?.name ?? "pôle"} (${ROLE_LABEL[inv.pole_role]?.toLowerCase()})`}
                  </span>
                  <Button variant="link" onClick={() => resend(inv.email)}>
                    Renvoyer
                  </Button>
                  <Button variant="link" onClick={() => run(() => supabase.from("invitations").delete().eq("id", inv.id), "Invitation annulée")}>
                    Annuler
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="flex flex-col gap-1 p-5">
          <h2 className="pb-2 text-[17px] font-bold">Membres ({o.members.length})</h2>
          {o.members.map((m) => (
            <MemberRow key={m.id} member={m} onRun={run} onRemove={() => askRemoveMember(m)} onRename={() => setRenaming({ user_id: m.user_id, full_name: m.profiles?.full_name, email: m.profiles?.email })} />
          ))}
          <NameSheet person={renaming} onClose={() => setRenaming(null)} onSaved={() => o.reload()} />
        </Card>
      </PageBody>

      <ConfirmSheet
        open={!!confirm}
        title={confirm?.title ?? ""}
        message={confirm?.message ?? ""}
        confirmLabel={confirm?.label ?? ""}
        danger
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          if (confirm && (await run(confirm.action, confirm.ok))) setConfirm(null);
        }}
      />
    </>
  );
}

function ColorPicker({ label, value, onChange }: { label: string; value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-muted">
        {label} : {colorName(value)}
      </span>
      <div className="flex flex-wrap gap-2">
        {PALETTE.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            aria-label={colorName(c)}
            aria-pressed={value?.toLowerCase() === c.toLowerCase()}
            className={cn("h-11 w-11 rounded-md border-2", value?.toLowerCase() === c.toLowerCase() ? "border-ink" : "border-transparent")}
          >
            <span className="mx-auto block h-7 w-7 rounded" style={{ background: c }} />
          </button>
        ))}
      </div>
    </div>
  );
}

function PoleRow({ pole, onRun, onDelete }: { pole: any; onRun: Run; onDelete: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const { poleMembers } = useOrg();
  const [name, setName] = useState(pole.name);
  const [editColor, setEditColor] = useState(false);
  const count = poleMembers.filter((pm) => pm.pole_id === pole.id).length;
  return (
    <li className="flex flex-col gap-2 border-t border-rule py-2.5 first:border-t-0">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setEditColor((v) => !v)} aria-label={`Couleur : ${colorName(pole.color)}. Changer`} className="flex h-11 w-11 shrink-0 items-center justify-center">
          <span className="h-2.5 w-8 rounded-full" style={{ background: pole.color }} />
        </button>
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} aria-label="Nom du pôle" />
        <span className="shrink-0 text-[13px] text-muted">{plural(count, "pers.", "pers.")}</span>
        {name.trim() && name !== pole.name && (
          <Button variant="secondary" onClick={() => onRun(() => supabase.from("poles").update({ name: name.trim() }).eq("id", pole.id), "Pôle renommé")}>
            Renommer
          </Button>
        )}
        <Button variant="link" className="text-late decoration-late" onClick={onDelete}>
          Supprimer
        </Button>
      </div>
      {editColor && (
        <div className="pl-12">
          <ColorPicker
            label="Couleur du pôle"
            value={pole.color}
            onChange={async (c) => {
              if (await onRun(() => supabase.from("poles").update({ color: c }).eq("id", pole.id), "Couleur changée")) setEditColor(false);
            }}
          />
        </div>
      )}
    </li>
  );
}

function MemberRow({ member, onRun, onRemove, onRename }: { member: any; onRun: Run; onRemove: () => void; onRename: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const { poles, poleMembers, isSuper, me } = useOrg();
  const mine = poleMembers.filter((pm) => pm.user_id === member.user_id);
  const isMe = member.user_id === me?.id;
  const others = poles.filter((p) => !mine.some((pm) => pm.pole_id === p.id));

  return (
    <div className="flex flex-col gap-2 border-t border-rule py-3 first:border-t-0">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar person={member.profiles} size={38} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-bold">{personName(member.profiles)}</p>
          <p className="truncate text-[13px] text-muted">
            {member.profiles?.email}{" "}
            <button type="button" onClick={onRename} className="ml-1 font-bold text-ink underline decoration-brand decoration-2 underline-offset-4">
              Changer le nom
            </button>
          </p>
        </div>
        <select
          className={cn(inputClass, "w-auto")}
          value={member.role}
          aria-label={`Rôle de ${personName(member.profiles)}`}
          disabled={(member.role === "president" && !isSuper) || isMe}
          onChange={(e) => onRun(() => supabase.from("org_members").update({ role: e.target.value }).eq("id", member.id), "Rôle mis à jour")}
        >
          <option value="membre">Membre</option>
          <option value="bureau">Bureau</option>
          {(isSuper || member.role === "president") && <option value="president">Président·e</option>}
        </select>
        {!isMe && (
          <Button variant="link" className="text-late decoration-late" onClick={onRemove}>
            Retirer
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:pl-[50px]">
        {mine.map((pm) => {
          const p = poles.find((x) => x.id === pm.pole_id);
          if (!p) return null;
          return (
            <span key={pm.id} className="flex items-center gap-1 rounded-full bg-paper py-1 pl-2.5 pr-1 text-[13px] font-semibold">
              <span aria-hidden="true" className="h-2 w-4 rounded-full" style={{ background: p.color }} />
              {p.name}
              <button
                type="button"
                className="min-h-8 rounded-full px-2 text-[13px] underline decoration-brand decoration-2 underline-offset-4"
                onClick={() => onRun(() => supabase.from("pole_members").update({ role: pm.role === "respo" ? "membre" : "respo" }).eq("id", pm.id), pm.role === "respo" ? "N'est plus respo" : "Devient respo")}
              >
                {pm.role === "respo" ? "Respo" : "Membre"}
              </button>
              <button
                type="button"
                aria-label={`Retirer du pôle ${p.name}`}
                className="min-h-8 rounded-full px-2 text-muted hover:text-late"
                onClick={() => onRun(() => supabase.from("pole_members").delete().eq("id", pm.id), `Retiré·e du pôle ${p.name}`)}
              >
                Retirer
              </button>
            </span>
          );
        })}
        {others.length > 0 && (
          <select
            className="min-h-9 rounded-full border border-dashed border-[#A9B3C6] bg-transparent px-3 text-[13px] text-muted"
            value=""
            aria-label="Ajouter à un pôle"
            onChange={(e) => {
              const v = e.target.value;
              if (v) onRun(() => supabase.from("pole_members").insert({ pole_id: v, user_id: member.user_id, role: "membre" }), "Ajouté·e au pôle");
            }}
          >
            <option value="">Ajouter à un pôle</option>
            {others.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}
