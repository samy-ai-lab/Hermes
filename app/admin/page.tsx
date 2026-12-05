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
  const [people, setPeople] = useState<any[]>([]);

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
    const { data: ppl } = await supabase.rpc("admin_people");
    setPeople(ppl ?? []);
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
    const pres = president.trim().toLowerCase();
    if (pres) {
      const { data: created } = await supabase.from("organizations").select("id").eq("name", name.trim()).order("created_at", { ascending: false }).limit(1);
      // Si la personne n'a pas encore de compte, une invitation existe : on lui envoie l'e-mail.
      if (created?.[0])
        await fetch("/api/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "resend", orgId: created[0].id, email: pres }) }).catch(() => null);
    }
    toast(`Asso ${name.trim()} créée`);
    setName("");
    setPresident("");
    load();
  }

  /** Invitation par e-mail (mode invite) ou renvoi de l'e-mail d'une invitation existante (mode resend). */
  async function sendMail(orgId: string, email: string, mode: "invite" | "resend", role = "president") {
    const res = await fetch("/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, orgId, email, role }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error ?? "L'invitation n'a pas pu être envoyée.");
      return null;
    }
    if (json.status === "invited" && !json.emailSent) toast(`Invitation enregistrée, mais l'e-mail n'est pas parti : ${json.emailError ?? "erreur"}`, "error");
    return json;
  }

  async function setPres(orgId: string, email: string) {
    setError(null);
    const json = await sendMail(orgId, email, "invite");
    if (!json) return;
    toast(json.status === "added" ? "Président·e ajouté·e" : json.emailSent ? `Invitation envoyée par e-mail à ${email}` : "Invitation de président·e enregistrée");
    load();
  }

  async function addToOrg(person: any, orgId: string, role: string) {
    setError(null);
    const { error } = await supabase.rpc("invite_member", { p_org: orgId, p_email: person.email, p_org_role: role, p_pole: null, p_pole_role: null });
    if (error) return setError(error.message);
    toast(`${person.full_name || person.email} ajouté·e à ${orgs.find((o) => o.id === orgId)?.name ?? "l'asso"}`);
    load();
  }

  return (
    <main className="min-h-dvh bg-paper">
      <header className="rounded-b-[32px] bg-ink px-5 pb-6 pt-[max(env(safe-area-inset-top),1rem)] text-white">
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

        <PeopleSection people={people} orgs={orgs} onAdd={addToOrg} />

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
        <Link href={`/org/${org.id}`} className="flex min-h-11 items-center text-[15px] font-bold underline decoration-brand decoration-2 underline-offset-4">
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

function PeopleSection({ people, orgs, onAdd }: { people: any[]; orgs: any[]; onAdd: (p: any, orgId: string, role: string) => void }) {
  const [view, setView] = useState<"attente" | "tous">("attente");
  const [q, setQ] = useState("");
  const waiting = people.filter((p) => p.requested_at || (p.orgs?.length ?? 0) <= 1);
  const base = view === "attente" ? waiting : people;
  const list = base.filter((p) => `${p.full_name ?? ""} ${p.email}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[17px] font-bold">Comptes</h2>
        <div className="flex gap-1 rounded-full bg-[#DDE2EC] p-1" role="tablist" aria-label="Quels comptes">
          {(
            [
              ["attente", `En attente (${waiting.length})`],
              ["tous", `Tous (${people.length})`],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn("min-h-10 rounded-full px-3 text-[14px]", view === v ? "bg-white font-bold shadow-[0_2px_0_#C3CAD8]" : "font-medium text-muted")}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-[14px] text-muted">En attente : les comptes qui ont fait une demande, ou qui ne sont dans aucune asso ou dans une seule.</p>
      {base.length > 6 && <input className={inputClass} placeholder="Chercher un nom ou une adresse" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Chercher un compte" />}
      {list.length === 0 && <p className="text-[14px] text-muted">Personne ici pour l'instant.</p>}
      {list.map((p) => (
        <PersonRow key={p.user_id} person={p} orgs={orgs} onAdd={onAdd} />
      ))}
    </Card>
  );
}

const ROLE_NAMES: Record<string, string> = { president: "présidence", bureau: "bureau", membre: "membre" };

function PersonRow({ person, orgs, onAdd }: { person: any; orgs: any[]; onAdd: (p: any, orgId: string, role: string) => void }) {
  const mine: any[] = person.orgs ?? [];
  const others = orgs.filter((o) => !mine.some((m) => m.id === o.id));
  const [org, setOrg] = useState(person.requested_org && others.some((o) => o.id === person.requested_org) ? person.requested_org : others[0]?.id ?? "");
  const [role, setRole] = useState("membre");
  return (
    <div className="flex flex-col gap-2 border-t border-rule pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-[15px] font-bold">{person.full_name || "Nom pas encore renseigné"}</p>
        <p className="text-[13px] text-muted">Compte créé le {new Date(person.created_at).toLocaleDateString("fr-FR")}</p>
      </div>
      <p className="text-[14px] text-muted">{person.email}</p>
      <p className="text-[14px]">
        {mine.length === 0 ? "Dans aucune asso" : `Dans : ${mine.map((m) => `${m.name} (${ROLE_NAMES[m.role] ?? m.role})`).join(", ")}`}
        {person.requested_at && (
          <span className="font-semibold text-brand-ink">
            {" "}
            · Demande : {person.requested_org_name ?? "pas d'asso choisie"}
          </span>
        )}
      </p>
      {person.message && <p className="text-[14px] text-muted">« {person.message} »</p>}
      {others.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <select className={cn(inputClass, "w-auto min-w-[160px] flex-1")} value={org} onChange={(e) => setOrg(e.target.value)} aria-label={`Asso pour ${person.email}`}>
            {others.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <select className={cn(inputClass, "w-auto")} value={role} onChange={(e) => setRole(e.target.value)} aria-label="Rôle">
            <option value="membre">Membre</option>
            <option value="bureau">Bureau</option>
            <option value="president">Président·e</option>
          </select>
          <Button variant="secondary" disabled={!org} onClick={() => onAdd(person, org, role)}>
            Ajouter à l'asso
          </Button>
        </div>
      )}
    </div>
  );
}
