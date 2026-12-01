"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { personName } from "@/lib/format";
import { Button, Empty, ErrorBox, Field, cardClass, inputClass } from "@/components/ui";

const COLORS = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#8b5cf6"];

export default function Admin() {
  const supabase = useMemo(() => createClient(), []);
  const [me, setMe] = useState<any>(null);
  const [orgs, setOrgs] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [invites, setInvites] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState(COLORS[0]);
  const [president, setPresident] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return (window.location.href = "/login");
    const [p, o, m, i] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).single(),
      supabase.from("organizations").select("*").order("created_at"),
      supabase.from("org_members").select("org_id, role, profiles(full_name, email)"),
      supabase.from("invitations").select("org_id, email, org_role").is("accepted_at", null),
    ]);
    setMe(p.data);
    setOrgs(o.data ?? []);
    setMembers(m.data ?? []);
    setInvites(i.data ?? []);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <p className="p-6 text-slate-500">Chargement…</p>;
  if (!me?.is_super_admin) {
    return (
      <div className="mx-auto max-w-sm p-6">
        <Empty>
          Réservé au super admin. <Link href="/home" className="text-indigo-600">Retour</Link>
        </Empty>
      </div>
    );
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc("create_org", { p_name: name, p_color: color, p_president_email: president || null });
    setBusy(false);
    if (error) return setError(error.message);
    setName("");
    setPresident("");
    setInfo("Asso créée ✅");
    setTimeout(() => setInfo(null), 3000);
    load();
  }

  async function setPres(orgId: string, email: string) {
    setError(null);
    const { data, error } = await supabase.rpc("invite_member", { p_org: orgId, p_email: email, p_org_role: "president", p_pole: null, p_pole_role: null });
    if (error) return setError(error.message);
    setInfo(data === "added" ? "Président·e ajouté·e ✅" : "Invitation de président·e enregistrée ✉️");
    setTimeout(() => setInfo(null), 3000);
    load();
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 pb-16 pt-[max(env(safe-area-inset-top),1.5rem)]">
      <div className="flex items-center gap-3">
        <Link href="/home" className="text-slate-500">←</Link>
        <h1 className="text-2xl font-bold">Administration</h1>
      </div>
      <ErrorBox error={error} />
      {info && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">{info}</p>}

      <form onSubmit={create} className={`${cardClass} flex flex-col gap-3 p-5`}>
        <h2 className="font-semibold">Créer une asso</h2>
        <Field label="Nom">
          <input className={inputClass} required value={name} onChange={(e) => setName(e.target.value)} placeholder="Numéris, AIR, BDE…" />
        </Field>
        <div className="flex flex-wrap gap-2">
          {COLORS.map((c) => (
            <button key={c} type="button" onClick={() => setColor(c)} className={`h-7 w-7 rounded-full ${color === c ? "ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-slate-900" : ""}`} style={{ background: c }} />
          ))}
        </div>
        <Field label="E-mail du président·e (facultatif)">
          <input type="email" className={inputClass} value={president} onChange={(e) => setPresident(e.target.value)} placeholder="president@eleve.isep.fr" />
        </Field>
        <Button type="submit" disabled={busy} className="self-start">
          Créer
        </Button>
      </form>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Assos ({orgs.length})</h2>
        {orgs.length === 0 && <Empty>Aucune asso pour l'instant.</Empty>}
        {orgs.map((o) => {
          const om = members.filter((m) => m.org_id === o.id);
          const pres = om.filter((m) => m.role === "president");
          const presInv = invites.filter((i) => i.org_id === o.id && i.org_role === "president");
          return <OrgRow key={o.id} org={o} count={om.length} pres={pres} presInv={presInv} onSetPres={setPres} />;
        })}
      </section>
    </main>
  );
}

function OrgRow({ org, count, pres, presInv, onSetPres }: any) {
  const [email, setEmail] = useState("");
  return (
    <div className={`${cardClass} flex flex-col gap-3 p-4`}>
      <div className="flex items-center gap-3">
        <span className="h-10 w-10 rounded-xl" style={{ background: org.color }} />
        <div className="flex-1">
          <p className="font-semibold">{org.name}</p>
          <p className="text-xs text-slate-500">{count} membre{count > 1 ? "s" : ""}</p>
        </div>
        <Link href={`/org/${org.id}`} className="text-sm font-medium text-indigo-600 dark:text-indigo-400">
          Ouvrir →
        </Link>
      </div>
      <div className="text-sm">
        <span className="text-slate-500">Président·e : </span>
        {pres.length === 0 && presInv.length === 0 && <span className="text-slate-400">aucun</span>}
        {pres.map((p: any, i: number) => (
          <span key={i} className="mr-2 font-medium">{personName(p.profiles)}</span>
        ))}
        {presInv.map((p: any, i: number) => (
          <span key={`i${i}`} className="mr-2 text-slate-500">{p.email} (invité·e)</span>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (email.trim()) onSetPres(org.id, email.trim());
          setEmail("");
        }}
        className="flex gap-2"
      >
        <input type="email" className={inputClass} placeholder="Ajouter un·e président·e (e-mail)" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button type="submit" variant="secondary">
          OK
        </Button>
      </form>
    </div>
  );
}
