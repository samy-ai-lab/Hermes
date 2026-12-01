"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useOrg } from "@/lib/org-context";
import { ROLE_LABEL, personName } from "@/lib/format";
import { Avatar, Button, Empty, ErrorBox, Field, cardClass, inputClass } from "@/components/ui";

const COLORS = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#8b5cf6", "#14b8a6", "#64748b"];

export default function Settings() {
  const o = useOrg();
  const supabase = useMemo(() => createClient(), []);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [name, setName] = useState(o.org.name);
  const [color, setColor] = useState(o.org.color);
  const [newPole, setNewPole] = useState("");
  const [newPoleColor, setNewPoleColor] = useState(COLORS[1]);
  const [invEmail, setInvEmail] = useState("");
  const [invRole, setInvRole] = useState("membre");
  const [invPole, setInvPole] = useState("");
  const [invPoleRole, setInvPoleRole] = useState("membre");
  const [pending, setPending] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  const loadPending = useCallback(async () => {
    const { data } = await supabase
      .from("invitations")
      .select("*")
      .eq("org_id", o.org.id)
      .is("accepted_at", null)
      .order("created_at", { ascending: false });
    setPending(data ?? []);
  }, [o.org.id, supabase]);

  useEffect(() => {
    loadPending();
  }, [loadPending]);

  if (!o.isPresident) return <Empty>Seul le président de l'asso a accès aux réglages.</Empty>;

  function flash(msg: string) {
    setInfo(msg);
    setTimeout(() => setInfo(null), 3000);
  }

  async function run(fn: () => PromiseLike<{ error: any }>, ok?: string) {
    setBusy(true);
    setError(null);
    const { error } = await fn();
    setBusy(false);
    if (error) {
      setError(error.message);
      return false;
    }
    await o.reload();
    await loadPending();
    if (ok) flash(ok);
    return true;
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.rpc("invite_member", {
      p_org: o.org.id,
      p_email: invEmail,
      p_org_role: invRole,
      p_pole: invPole || null,
      p_pole_role: invPole ? invPoleRole : null,
    });
    setBusy(false);
    if (error) return setError(error.message);
    setInvEmail("");
    await o.reload();
    await loadPending();
    flash(
      data === "added"
        ? "Ajouté·e directement (la personne avait déjà un compte) ✅"
        : "Invitation enregistrée : la personne sera ajoutée à sa première connexion ✉️"
    );
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-bold">Réglages de {o.org.name}</h1>
      <ErrorBox error={error} />
      {info && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">{info}</p>}

      {/* Asso */}
      <section className={`${cardClass} flex flex-col gap-3 p-5`}>
        <h2 className="font-semibold">L'asso</h2>
        <Field label="Nom">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <ColorPicker value={color} onChange={setColor} />
        <Button
          disabled={busy}
          onClick={() => run(() => supabase.from("organizations").update({ name: name.trim(), color }).eq("id", o.org.id), "Enregistré ✅")}
          className="self-start"
        >
          Enregistrer
        </Button>
      </section>

      {/* Pôles */}
      <section className={`${cardClass} flex flex-col gap-3 p-5`}>
        <h2 className="font-semibold">Pôles</h2>
        {o.poles.length === 0 && <p className="text-sm text-slate-500">Crée tes pôles : Créa, Com, Partenariats, Event…</p>}
        <ul className="flex flex-col gap-2">
          {o.poles.map((p) => (
            <PoleRow key={p.id} pole={p} onRun={run} />
          ))}
        </ul>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newPole.trim()) return;
            if (
              await run(
                () => supabase.from("poles").insert({ org_id: o.org.id, name: newPole.trim(), color: newPoleColor, position: o.poles.length }),
                "Pôle créé ✅"
              )
            ) {
              setNewPole("");
              setNewPoleColor(COLORS[(o.poles.length + 2) % COLORS.length]);
            }
          }}
          className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50"
        >
          <div className="flex gap-2">
            <input className={inputClass} placeholder="Nom du nouveau pôle" value={newPole} onChange={(e) => setNewPole(e.target.value)} />
            <Button type="submit" disabled={busy || !newPole.trim()}>
              Ajouter
            </Button>
          </div>
          <ColorPicker value={newPoleColor} onChange={setNewPoleColor} />
        </form>
      </section>

      {/* Inviter */}
      <section className={`${cardClass} flex flex-col gap-3 p-5`}>
        <h2 className="font-semibold">Inviter quelqu'un</h2>
        <p className="text-sm text-slate-500">
          Saisis l'adresse avec laquelle la personne se connectera (Google ou ISEP). Partage-lui ensuite le lien de l'appli.
        </p>
        <form onSubmit={invite} className="flex flex-col gap-3">
          <input type="email" required className={inputClass} placeholder="prenom.nom@eleve.isep.fr" value={invEmail} onChange={(e) => setInvEmail(e.target.value)} />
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
          <Button type="submit" disabled={busy} className="self-start">
            Inviter
          </Button>
        </form>

        {pending.length > 0 && (
          <div className="mt-2">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">En attente de première connexion</p>
            <ul className="flex flex-col gap-1">
              {pending.map((inv) => (
                <li key={inv.id} className="flex items-center gap-2 rounded-xl bg-slate-50 p-2 text-sm dark:bg-slate-800/50">
                  <span className="flex-1 truncate">{inv.email}</span>
                  <span className="text-xs text-slate-500">
                    {ROLE_LABEL[inv.org_role]}
                    {inv.pole_id && ` · ${o.poles.find((p) => p.id === inv.pole_id)?.name ?? "pôle"} (${ROLE_LABEL[inv.pole_role]})`}
                  </span>
                  <button className="text-slate-400 hover:text-red-500" onClick={() => run(() => supabase.from("invitations").delete().eq("id", inv.id))} aria-label="Annuler">
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Membres */}
      <section className={`${cardClass} flex flex-col gap-3 p-5`}>
        <h2 className="font-semibold">Membres ({o.members.length})</h2>
        <ul className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
          {o.members.map((m) => (
            <MemberRow key={m.id} member={m} onRun={run} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {COLORS.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          className={`h-7 w-7 rounded-full transition ${value === c ? "ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-slate-900" : ""}`}
          style={{ background: c }}
          aria-label={c}
        />
      ))}
    </div>
  );
}

function PoleRow({ pole, onRun }: { pole: any; onRun: (fn: () => PromiseLike<{ error: any }>, ok?: string) => Promise<boolean> }) {
  const supabase = useMemo(() => createClient(), []);
  const { poleMembers } = useOrg();
  const [name, setName] = useState(pole.name);
  const count = poleMembers.filter((pm) => pm.pole_id === pole.id).length;
  return (
    <li className="flex items-center gap-2">
      <span className="h-6 w-6 shrink-0 rounded-full" style={{ background: pole.color }} />
      <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
      <span className="shrink-0 text-xs text-slate-500">{count} pers.</span>
      {name !== pole.name && (
        <Button variant="secondary" onClick={() => onRun(() => supabase.from("poles").update({ name: name.trim() }).eq("id", pole.id), "Renommé ✅")}>
          OK
        </Button>
      )}
      <button
        className="shrink-0 px-2 text-slate-400 hover:text-red-500"
        onClick={() => confirm(`Supprimer le pôle ${pole.name} ?`) && onRun(() => supabase.from("poles").delete().eq("id", pole.id), "Pôle supprimé")}
        aria-label="Supprimer"
      >
        🗑
      </button>
    </li>
  );
}

function MemberRow({ member, onRun }: { member: any; onRun: (fn: () => PromiseLike<{ error: any }>, ok?: string) => Promise<boolean> }) {
  const supabase = useMemo(() => createClient(), []);
  const { poles, poleMembers, isSuper, me } = useOrg();
  const [addPole, setAddPole] = useState("");
  const mine = poleMembers.filter((pm) => pm.user_id === member.user_id);
  const isMe = member.user_id === me?.id;

  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex items-center gap-3">
        <Avatar person={member.profiles} size={36} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{personName(member.profiles)}</p>
          <p className="truncate text-xs text-slate-500">{member.profiles?.email}</p>
        </div>
        <select
          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-900"
          value={member.role}
          disabled={(member.role === "president" && !isSuper) || isMe}
          onChange={(e) => onRun(() => supabase.from("org_members").update({ role: e.target.value }).eq("id", member.id), "Rôle mis à jour ✅")}
        >
          <option value="membre">Membre</option>
          <option value="bureau">Bureau</option>
          {(isSuper || member.role === "president") && <option value="president">Président·e</option>}
        </select>
        {!isMe && (
          <button
            className="px-1 text-slate-400 hover:text-red-500"
            onClick={() =>
              confirm(`Retirer ${personName(member.profiles)} de l'asso ?`) &&
              onRun(async () => {
                const poleIds = poles.map((p) => p.id);
                if (poleIds.length) await supabase.from("pole_members").delete().eq("user_id", member.user_id).in("pole_id", poleIds);
                return supabase.from("org_members").delete().eq("id", member.id);
              }, "Membre retiré")
            }
            aria-label="Retirer"
          >
            ✕
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-12">
        {mine.map((pm) => {
          const p = poles.find((x) => x.id === pm.pole_id);
          if (!p) return null;
          return (
            <span key={pm.id} className="flex items-center gap-1 rounded-full py-0.5 pl-2 pr-1 text-xs font-medium text-white" style={{ background: p.color }}>
              {p.name}
              <button
                title="Passer respo / membre"
                className="rounded-full bg-white/20 px-1.5"
                onClick={() =>
                  onRun(() => supabase.from("pole_members").update({ role: pm.role === "respo" ? "membre" : "respo" }).eq("id", pm.id), "Rôle de pôle mis à jour ✅")
                }
              >
                {pm.role === "respo" ? "★ Respo" : "Membre"}
              </button>
              <button className="px-1" onClick={() => onRun(() => supabase.from("pole_members").delete().eq("id", pm.id))} aria-label="Retirer du pôle">
                ✕
              </button>
            </span>
          );
        })}
        {poles.filter((p) => !mine.some((pm) => pm.pole_id === p.id)).length > 0 && (
          <select
            className="rounded-full border border-dashed border-slate-300 bg-transparent px-2 py-0.5 text-xs text-slate-500 dark:border-slate-700"
            value={addPole}
            onChange={async (e) => {
              const v = e.target.value;
              setAddPole("");
              if (v) await onRun(() => supabase.from("pole_members").insert({ pole_id: v, user_id: member.user_id, role: "membre" }), "Ajouté au pôle ✅");
            }}
          >
            <option value="">+ Ajouter à un pôle</option>
            {poles
              .filter((p) => !mine.some((pm) => pm.pole_id === p.id))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        )}
      </div>
    </li>
  );
}
