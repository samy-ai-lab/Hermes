"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/providers";
import { PALETTE, colorName, personName, plural } from "@/lib/format";
import { Button, Card, Empty, ErrorText, Field, Loading, cn, inputClass } from "@/components/ui";

export default function Admin() {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const [me, setMe] = useState<any>(null);
  const [orgs, setOrgs] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [invites, setInvites] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState(PALETTE[0]);
  const [president, setPresident] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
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

  if (loading) return <Loading />;
  if (!me?.is_super_admin)
    return (
      <div className="mx-auto max-w-sm p-6">
        <Empty action={<Link href="/home" className="font-bold underline">Revenir à l'accueil</Link>}>L'administration est réservée aux super admins.</Empty>
      </div>
    );

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc("create_org", { p_name: name.trim(), p_color: color, p_president_email: president.trim() || null });
    setBusy(false);
    if (error) return setError(error.message);
    toast(`Asso ${name.trim()} créée`);
    setName("");
    setPresident("");
    load();
  }

  async function setPres(orgId: string, email: string) {
    setError(null);
    const { data, error } = await supabase.rpc("invite_member", { p_org: orgId, p_email: email, p_org_role: "president", p_pole: null, p_pole_role: null });
    if (error) return setError(error.message);
    toast(data === "added" ? "Président·e ajouté·e" : "Invitation de président·e enregistrée");
    load();
  }

  return (
    <main className="min-h-dvh bg-paper">
      <header className="bg-ink px-5 pb-6 pt-[max(env(safe-area-inset-top),1rem)] text-white">
        <div className="mx-auto max-w-3xl">
          <Link href="/home?choisir=1" className="flex min-h-11 items-center text-[15px] font-semibold text-ink-muted hover:text-white">
            Accueil
          </Link>
          <h1 className="mt-2 font-display text-[38px] leading-none">Administration</h1>
          <p className="mt-2 text-[15px] text-ink-muted">{plural(orgs.length, "asso", "assos")}</p>
        </div>
      </header>
      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-5 py-5">
        <ErrorText error={error} />
        <Card className="p-5">
          <form onSubmit={create} className="flex flex-col gap-3.5">
            <h2 className="text-[17px] font-bold">Créer une asso</h2>
            <Field label="Nom">
              <input className={inputClass} required value={name} onChange={(e) => setName(e.target.value)} placeholder="Numéris, AIR, BDE…" />
            </Field>
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-semibold text-muted">Couleur : {colorName(color)}</span>
              <div className="flex flex-wrap gap-2">
                {PALETTE.map((c) => (
                  <button key={c} type="button" onClick={() => setColor(c)} aria-label={colorName(c)} aria-pressed={color === c} className={cn("h-11 w-11 rounded-md border-2", color === c ? "border-ink" : "border-transparent")}>
                    <span className="mx-auto block h-7 w-7 rounded" style={{ background: c }} />
                  </button>
                ))}
              </div>
            </div>
            <Field label="Adresse du président ou de la présidente (facultatif)">
              <input type="email" className={inputClass} value={president} onChange={(e) => setPresident(e.target.value)} placeholder="prenom.nom@eleve.isep.fr" />
            </Field>
            <Button type="submit" disabled={busy || !name.trim()} className="self-start">
              Créer l'asso
            </Button>
          </form>
        </Card>

        {orgs.length === 0 && <Empty>Aucune asso pour l'instant.</Empty>}
        {orgs.map((o) => {
          const om = members.filter((m) => m.org_id === o.id);
          return (
            <OrgRow
              key={o.id}
              org={o}
              count={om.length}
              pres={om.filter((m) => m.role === "president")}
              presInv={invites.filter((i) => i.org_id === o.id && i.org_role === "president")}
              onSetPres={setPres}
            />
          );
        })}
      </div>
    </main>
  );
}

function OrgRow({ org, count, pres, presInv, onSetPres }: any) {
  const [email, setEmail] = useState("");
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="h-10 w-2 rounded-full" style={{ background: org.color }} />
        <div className="flex-1">
          <p className="font-display text-[26px] leading-tight">{org.name}</p>
          <p className="text-[13px] text-muted">{plural(count, "membre", "membres")}</p>
        </div>
        <Link href={`/org/${org.id}`} className="flex min-h-11 items-center text-[15px] font-bold underline underline-offset-2">
          Ouvrir
        </Link>
      </div>
      <div className="flex flex-col gap-1 text-[14px]">
        <span className="text-[13px] font-semibold text-muted">Président·e</span>
        {pres.length === 0 && presInv.length === 0 && <span className="text-muted">Personne pour l'instant</span>}
        {pres.map((p: any, i: number) => (
          <span key={i}>
            <strong>{personName(p.profiles)}</strong> <span className="text-muted">{p.profiles?.email}</span>
          </span>
        ))}
        {presInv.map((p: any, i: number) => (
          <span key={`i${i}`} className="text-muted">
            {p.email}, invité·e, pas encore connecté·e
          </span>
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
        <input type="email" className={inputClass} placeholder="Adresse d'un·e président·e" aria-label="Adresse d'un président ou d'une présidente" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button type="submit" variant="secondary">
          Nommer
        </Button>
      </form>
    </Card>
  );
}
