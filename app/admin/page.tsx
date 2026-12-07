"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/providers";
import { Logo } from "@/components/brand";
import { NotifLevelPicker } from "@/components/notif-level";
import { PALETTE, ROLE_LABEL, colorName, personName, plural } from "@/lib/format";
import { Avatar, Button, Card, ConfirmSheet, Empty, ErrorText, Field, Loading, Segmented, Sheet, Switch, cn, inputClass } from "@/components/ui";

type Tab = "assos" | "comptes" | "vacances";
const ROLE_ORDER: Record<string, number> = { president: 0, bureau: 1, membre: 2 };

export default function Admin() {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const [me, setMe] = useState<any>(null);
  const [orgs, setOrgs] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [invites, setInvites] = useState<any[]>([]);
  const [poles, setPoles] = useState<any[]>([]);
  const [poleMembers, setPoleMembers] = useState<any[]>([]);
  const [openMissions, setOpenMissions] = useState<Record<string, number>>({});
  const [people, setPeople] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("assos");
  const [detail, setDetail] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return (window.location.href = "/login");
    const [p, o, m, i, pl, pm, ms, ppl] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).single(),
      supabase.from("organizations").select("*").order("name"),
      supabase.from("org_members").select("id, org_id, user_id, role, created_at, profiles(id, full_name, email, avatar_url)"),
      supabase.from("invitations").select("id, org_id, email, org_role, created_at").is("accepted_at", null),
      supabase.from("poles").select("id, org_id, name, color").order("position"),
      supabase.from("pole_members").select("pole_id, user_id, role"),
      supabase.from("missions").select("org_id, status").in("status", ["a_faire", "en_cours", "rendu", "a_revoir"]),
      supabase.rpc("admin_people"),
    ]);
    setMe(p.data);
    setOrgs(o.data ?? []);
    setMembers(m.data ?? []);
    setInvites(i.data ?? []);
    setPoles(pl.data ?? []);
    setPoleMembers(pm.data ?? []);
    const counts: Record<string, number> = {};
    for (const x of ms.data ?? []) counts[x.org_id] = (counts[x.org_id] ?? 0) + 1;
    setOpenMissions(counts);
    setPeople(ppl.data ?? []);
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

  const waiting = people.filter((p) => (p.orgs?.length ?? 0) === 0);
  const requests = people.filter((p) => p.requested_at);
  const current = orgs.find((o) => o.id === detail) ?? null;

  /** Invitation par e-mail (mode invite) ou renvoi de l'e-mail d'une invitation existante (mode resend). */
  async function sendMail(orgId: string, email: string, mode: "invite" | "resend", role = "president") {
    const res = await fetch("/api/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode, orgId, email, role }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast(json.error ?? "L'invitation n'a pas pu être envoyée.", "error");
      return null;
    }
    if (json.status === "invited" && !json.emailSent) toast(`Invitation enregistrée, mais l'e-mail n'est pas parti : ${json.emailError ?? "erreur"}`, "error");
    return json;
  }

  async function addToOrg(person: any, orgId: string, role: string) {
    const { error } = await supabase.rpc("invite_member", { p_org: orgId, p_email: person.email, p_org_role: role, p_pole: null, p_pole_role: null });
    if (error) return toast(error.message, "error");
    toast(`${person.full_name || person.email} ajouté·e à ${orgs.find((o) => o.id === orgId)?.name ?? "l'asso"}`);
    load();
  }

  return (
    <main className="min-h-dvh bg-paper">
      <header className="rounded-b-[32px] bg-ink px-5 pb-7 pt-[max(env(safe-area-inset-top),1rem)] text-white">
        <div className="mx-auto max-w-5xl">
          <div className="flex items-center justify-between">
            <Link href="/home?choisir=1" className="flex min-h-11 items-center gap-2.5 font-display text-[20px]">
              <Logo size={32} />
              Hermes
            </Link>
            <Button variant="onInk" onClick={() => setCreating(true)}>
              Nouvelle asso
            </Button>
          </div>
          <h1 className="mt-5 font-display text-[38px] leading-none">Administration</h1>
          <div className="mt-5 grid grid-cols-3 gap-2.5 sm:max-w-xl">
            <Stat value={orgs.length} label={orgs.length > 1 ? "assos" : "asso"} onClick={() => setTab("assos")} />
            <Stat value={people.length} label={people.length > 1 ? "comptes" : "compte"} onClick={() => setTab("comptes")} />
            <Stat value={waiting.length} label="en attente" highlight={waiting.length > 0} onClick={() => setTab("comptes")} />
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-5xl flex-col gap-4 px-5 py-5">
        <Segmented
          label="Section"
          value={tab}
          onChange={setTab}
          options={[
            { value: "assos", label: "Assos" },
            { value: "comptes", label: "Comptes", count: waiting.length || undefined },
            { value: "vacances", label: "Vacances" },
          ]}
        />
        <ErrorText error={error} />

        {tab === "assos" &&
          (orgs.length === 0 ? (
            <Empty
              action={
                <Button variant="secondary" onClick={() => setCreating(true)}>
                  Créer la première asso
                </Button>
              }
            >
              Aucune asso pour l'instant.
            </Empty>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {orgs.map((o) => {
                const om = members.filter((m) => m.org_id === o.id);
                const pres = om.filter((m) => m.role === "president");
                const pendingPres = invites.filter((i) => i.org_id === o.id && i.org_role === "president");
                const orgPoles = poles.filter((p) => p.org_id === o.id);
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setDetail(o.id)}
                    className="flex flex-col gap-3 rounded-md bg-white p-4 text-left shadow-card transition-shadow hover:shadow-lift"
                  >
                    <span className="flex items-center gap-3">
                      <span aria-hidden="true" className="h-11 w-2 shrink-0 rounded-full" style={{ background: o.color }} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-display text-[26px] leading-tight">{o.name}</span>
                        <span className="block text-[14px] text-muted">
                          {plural(om.length, "membre", "membres")}, {plural(orgPoles.length, "pôle", "pôles")}, {plural(openMissions[o.id] ?? 0, "mission en cours", "missions en cours")}
                        </span>
                      </span>
                      <span className="flex -space-x-2">
                        {om
                          .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role])
                          .slice(0, 4)
                          .map((m) => (
                            <span key={m.id} className="rounded-full ring-2 ring-white">
                              <Avatar person={m.profiles} size={30} />
                            </span>
                          ))}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-rule pt-2.5 text-[14px]">
                      <span className="text-muted">Présidence :</span>
                      {pres.length > 0 ? (
                        <span className="font-semibold">{pres.map((m) => personName(m.profiles)).join(", ")}</span>
                      ) : pendingPres.length > 0 ? (
                        <span className="font-semibold text-wait">{pendingPres[0].email}, pas encore connecté·e</span>
                      ) : (
                        <span className="font-semibold text-late">personne</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}

        {tab === "comptes" && <PeopleSection people={people} orgs={orgs} onAdd={addToOrg} onCreateOrg={() => setCreating(true)} onChanged={load} />}
        {tab === "vacances" && <HolidaysSection />}
      </div>

      <OrgDetailSheet
        org={current}
        members={members.filter((m) => m.org_id === current?.id)}
        invites={invites.filter((i) => i.org_id === current?.id)}
        poles={poles.filter((p) => p.org_id === current?.id)}
        poleMembers={poleMembers}
        requests={requests.filter((p) => p.requested_org === current?.id && !(p.orgs ?? []).some((x: any) => x.id === current?.id))}
        onClose={() => setDetail(null)}
        onChanged={load}
        onAdd={addToOrg}
        onInvite={async (email, role) => {
          if (!current) return;
          const json = await sendMail(current.id, email, "invite", role);
          if (json) {
            toast(json.status === "added" ? `${email} avait déjà un compte : ajouté·e directement` : json.emailSent ? `Invitation envoyée à ${email}` : "Invitation enregistrée");
            load();
          }
        }}
        onDeleted={(name) => {
          setDetail(null);
          toast(`Asso ${name} supprimée`);
          load();
        }}
      />
      <CreateOrgSheet
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={async (name, presEmail) => {
          if (presEmail) {
            const { data: created } = await supabase.from("organizations").select("id").eq("name", name).order("created_at", { ascending: false }).limit(1);
            // Si la personne n'a pas encore de compte, une invitation existe : on lui envoie l'e-mail.
            if (created?.[0])
              await fetch("/api/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "resend", orgId: created[0].id, email: presEmail }) }).catch(() => null);
          }
          toast(`Asso ${name} créée`);
          setCreating(false);
          load();
        }}
      />
    </main>
  );
}

function Stat({ value, label, highlight, onClick }: { value: number; label: string; highlight?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn("flex flex-col rounded-md px-3.5 py-3 text-left transition-colors", highlight ? "bg-brand text-ink" : "bg-ink-2 text-white hover:bg-[#33437A]")}>
      <span className="font-display text-[30px] leading-none">{value}</span>
      <span className={cn("mt-1 text-[13px] font-semibold", highlight ? "text-ink" : "text-ink-muted")}>{label}</span>
    </button>
  );
}

// ---------- Détail d'une asso : membres par rôle, pôles, invitations, suppression ----------

function OrgDetailSheet({
  org,
  members,
  invites,
  poles,
  poleMembers,
  requests,
  onClose,
  onChanged,
  onAdd,
  onInvite,
  onDeleted,
}: {
  org: any;
  members: any[];
  invites: any[];
  poles: any[];
  poleMembers: any[];
  requests: any[];
  onClose: () => void;
  onChanged: () => void;
  onAdd: (p: any, orgId: string, role: string) => void;
  onInvite: (email: string, role: string) => void;
  onDeleted: (name: string) => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const [q, setQ] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("membre");
  const [removing, setRemoving] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setQ("");
    setEmail("");
    setRole("membre");
  }, [org?.id]);

  if (!org) return <Sheet open={false} onClose={onClose} title="" wide>{null}</Sheet>;

  const polesOf = (userId: string) =>
    poleMembers
      .filter((pm) => pm.user_id === userId)
      .map((pm) => {
        const p = poles.find((x) => x.id === pm.pole_id);
        return p ? { ...p, respo: pm.role === "respo" } : null;
      })
      .filter(Boolean) as any[];
  const query = q.trim().toLowerCase();
  const shown = members
    .filter((m) => `${personName(m.profiles)} ${m.profiles?.email ?? ""}`.toLowerCase().includes(query))
    .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || personName(a.profiles).localeCompare(personName(b.profiles)));
  const groups = (["president", "bureau", "membre"] as const).map((r) => ({ role: r, list: shown.filter((m) => m.role === r) }));
  const seen = new Set<string>();
  const pending = invites.filter((i) => !seen.has(i.email) && seen.add(i.email));

  async function setMemberRole(m: any, r: string) {
    const { error } = await supabase.from("org_members").update({ role: r }).eq("id", m.id);
    if (error) return toast(error.message, "error");
    toast(`${personName(m.profiles)} : ${ROLE_LABEL[r]?.toLowerCase() ?? r}`);
    onChanged();
  }

  async function removeMember() {
    if (!removing) return;
    setBusy(true);
    const poleIds = poles.map((p) => p.id);
    if (poleIds.length) await supabase.from("pole_members").delete().eq("user_id", removing.user_id).in("pole_id", poleIds);
    const { error } = await supabase.from("org_members").delete().eq("id", removing.id);
    setBusy(false);
    if (error) return toast(error.message, "error");
    toast(`${personName(removing.profiles)} retiré·e de ${org.name}`);
    setRemoving(null);
    onChanged();
  }

  return (
    <>
      <Sheet open={!!org} onClose={onClose} title={org.name} wide>
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-3">
            <span aria-hidden="true" className="h-3 w-10 rounded-full" style={{ background: org.color }} />
            <span className="text-[14px] text-muted">
              {plural(members.length, "membre", "membres")}, {plural(poles.length, "pôle", "pôles")}
            </span>
            <Link href={`/org/${org.id}`} className="ml-auto inline-flex min-h-11 items-center rounded-md border-2 border-ink px-4 text-[15px] font-bold shadow-[0_2px_0_#14213D]">
              Ouvrir l'asso
            </Link>
          </div>

          <section className="flex flex-col gap-2 rounded-md bg-paper p-3.5">
            <h3 className="text-[15px] font-bold">Notifications de l'asso</h3>
            <NotifLevelPicker orgId={org.id} value={org.notif_level} onSaved={onChanged} />
          </section>

          {requests.length > 0 && (
            <section className="flex flex-col gap-2 rounded-md bg-brand-soft/60 p-3.5">
              <h3 className="text-[15px] font-bold">Demandes pour rejoindre {org.name}</h3>
              {requests.map((p) => (
                <div key={p.user_id} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 text-[14px]">
                    <strong>{p.full_name || p.email}</strong> <span className="text-muted">{p.email}</span>
                    {p.message && <span className="block text-muted">« {p.message} »</span>}
                  </span>
                  <Button variant="secondary" onClick={() => onAdd(p, org.id, "membre")}>
                    Ajouter comme membre
                  </Button>
                </div>
              ))}
            </section>
          )}

          <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[17px] font-bold">Membres</h3>
              {members.length > 6 && <input type="search" className={cn(inputClass, "max-w-xs")} placeholder="Chercher un membre" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Chercher un membre" />}
            </div>
            {members.length === 0 && <p className="text-[14px] text-muted">Personne dans cette asso pour l'instant.</p>}
            {groups.map(
              (g) =>
                g.list.length > 0 && (
                  <div key={g.role} className="flex flex-col">
                    <p className="pb-1 pt-2 text-[13px] font-semibold text-muted">
                      {g.role === "president" ? "Présidence" : g.role === "bureau" ? "Bureau" : "Membres"} ({g.list.length})
                    </p>
                    {g.list.map((m) => (
                      <div key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-rule py-2.5">
                        <Avatar person={m.profiles} size={36} />
                        <div className="min-w-[160px] flex-1">
                          <p className="text-[15px] font-bold">{personName(m.profiles)}</p>
                          <p className="text-[13px] text-muted">{m.profiles?.email}</p>
                          {polesOf(m.user_id).length > 0 && (
                            <p className="mt-1 flex flex-wrap gap-1">
                              {polesOf(m.user_id).map((p: any) => (
                                <span key={p.id} className="flex items-center gap-1 rounded-full bg-paper px-2 py-0.5 text-[12px] font-semibold">
                                  <span aria-hidden="true" className="h-1.5 w-3 rounded-full" style={{ background: p.color }} />
                                  {p.name}
                                  {p.respo ? ", respo" : ""}
                                </span>
                              ))}
                            </p>
                          )}
                        </div>
                        <select className={cn(inputClass, "min-h-10 w-auto")} value={m.role} onChange={(e) => setMemberRole(m, e.target.value)} aria-label={`Rôle de ${personName(m.profiles)}`}>
                          <option value="membre">Membre</option>
                          <option value="bureau">Bureau</option>
                          <option value="president">Président·e</option>
                        </select>
                        <Button variant="link" className="text-[14px] text-late decoration-late" onClick={() => setRemoving(m)}>
                          Retirer
                        </Button>
                      </div>
                    ))}
                  </div>
                )
            )}
          </section>

          <section className="flex flex-col gap-2 border-t border-rule pt-4">
            <h3 className="text-[17px] font-bold">Inviter par e-mail</h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (email.trim()) onInvite(email.trim(), role);
                setEmail("");
              }}
              className="flex flex-wrap gap-2"
            >
              <input type="email" className={cn(inputClass, "min-w-[200px] flex-1")} placeholder="prenom.nom@eleve.isep.fr" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Adresse à inviter" />
              <select className={cn(inputClass, "w-auto")} value={role} onChange={(e) => setRole(e.target.value)} aria-label="Rôle">
                <option value="membre">Membre</option>
                <option value="bureau">Bureau</option>
                <option value="president">Président·e</option>
              </select>
              <Button type="submit" variant="secondary" disabled={!email.trim()}>
                Inviter
              </Button>
            </form>
            {pending.length > 0 && (
              <div className="flex flex-col gap-1 pt-1">
                <p className="text-[13px] font-semibold text-muted">En attente de première connexion</p>
                {pending.map((inv) => (
                  <p key={inv.id} className="text-[14px]">
                    {inv.email} <span className="text-muted">({ROLE_LABEL[inv.org_role]?.toLowerCase() ?? inv.org_role})</span>
                  </p>
                ))}
              </div>
            )}
          </section>

          <section className="flex flex-col gap-2 rounded-md border-2 border-late-soft p-4">
            <h3 className="text-[15px] font-bold text-late">Supprimer l'asso</h3>
            <p className="text-[14px] text-muted">Efface ses pôles, missions, événements, annonces et invitations. Les comptes des membres restent.</p>
            <Button variant="danger" className="self-start" onClick={() => setDeleting(true)}>
              Supprimer {org.name}
            </Button>
          </section>
        </div>
      </Sheet>
      <ConfirmSheet
        open={!!removing}
        title={`Retirer ${removing ? personName(removing.profiles) : ""} de ${org.name} ?`}
        message="La personne n'aura plus accès à l'asso. Son compte reste ; sans autre asso, elle repasse en attente."
        confirmLabel="Retirer de l'asso"
        danger
        busy={busy}
        onClose={() => setRemoving(null)}
        onConfirm={removeMember}
      />
      <DeleteOrgSheet org={deleting ? org : null} onClose={() => setDeleting(false)} onDeleted={(name) => { setDeleting(false); onDeleted(name); }} />
    </>
  );
}

// ---------- Créer une asso ----------

function CreateOrgSheet({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (name: string, presEmail: string) => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [name, setName] = useState("");
  const [color, setColor] = useState(PALETTE[0]);
  const [president, setPresident] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setColor(PALETTE[0]);
    setPresident("");
    setError(null);
  }, [open]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc("create_org", { p_name: name.trim(), p_color: color, p_president_email: president.trim() || null });
    setBusy(false);
    if (error) return setError(error.message);
    onCreated(name.trim(), president.trim().toLowerCase());
  }

  return (
    <Sheet open={open} onClose={onClose} title="Nouvelle asso">
      <form onSubmit={create} className="flex flex-col gap-3.5">
        <Field label="Nom">
          <input className={inputClass} required value={name} onChange={(e) => setName(e.target.value)} placeholder="Numéris, AIR, BDE…" />
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-muted">Couleur : {colorName(color)}</span>
          <div className="flex flex-wrap gap-2">
            {PALETTE.map((c) => (
              <button key={c} type="button" onClick={() => setColor(c)} aria-label={colorName(c)} aria-pressed={color === c} className={cn("h-11 w-11 rounded-md border-2", color === c ? "border-ink" : "border-transparent")}>
                <span className="mx-auto block h-7 w-7 rounded-[8px]" style={{ background: c }} />
              </button>
            ))}
          </div>
        </div>
        <Field label="Adresse du président ou de la présidente (facultatif)" hint="La personne reçoit un e-mail d'invitation.">
          <input type="email" className={inputClass} value={president} onChange={(e) => setPresident(e.target.value)} placeholder="prenom.nom@eleve.isep.fr" />
        </Field>
        <ErrorText error={error} />
        <Button type="submit" disabled={busy || !name.trim()}>
          {busy ? "Création…" : "Créer l'asso"}
        </Button>
      </form>
    </Sheet>
  );
}

// ---------- Comptes : en attente, recherche, ajout à une asso ----------

function PeopleSection({ people, orgs, onAdd, onCreateOrg, onChanged }: { people: any[]; orgs: any[]; onAdd: (p: any, orgId: string, role: string) => void; onCreateOrg: () => void; onChanged: () => void }) {
  const [naming, setNaming] = useState<any>(null);
  const [view, setView] = useState<"attente" | "tous">("attente");
  const [q, setQ] = useState("");
  const waiting = people.filter((p) => p.requested_at || (p.orgs?.length ?? 0) === 0);
  const query = q.trim().toLowerCase();
  // Une recherche porte sur tous les comptes, quel que soit l'onglet.
  const base = query ? people : view === "attente" ? waiting : people;
  const list = base.filter((p) => `${p.full_name ?? ""} ${p.email} ${(p.orgs ?? []).map((o: any) => o.name).join(" ")} ${p.message ?? ""}`.toLowerCase().includes(query));
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[17px] font-bold">Comptes</h2>
        <Segmented
          label="Quels comptes"
          value={view}
          onChange={setView}
          options={[
            { value: "attente", label: "En attente", count: waiting.length || undefined },
            { value: "tous", label: `Tous (${people.length})` },
          ]}
        />
      </div>
      <p className="text-[14px] text-muted">
        Personne ne peut entrer seul dans une asso : un nouveau compte reste en attente jusqu'à ce que tu l'ajoutes (ou qu'un président l'invite par e-mail).
      </p>
      <input type="search" className={inputClass} placeholder="Chercher un nom, une adresse ou une asso" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Chercher un compte" />
      {query && <p className="text-[13px] text-muted">{plural(list.length, "résultat", "résultats")} parmi tous les comptes</p>}
      {list.length === 0 && <p className="text-[14px] text-muted">{query ? "Aucun compte ne correspond." : "Personne en attente pour l'instant."}</p>}
      {list.map((p) => (
        <PersonRow key={p.user_id} person={p} orgs={orgs} onAdd={onAdd} onCreateOrg={onCreateOrg} onRename={() => setNaming(p)} />
      ))}
      <NameSheet person={naming} onClose={() => setNaming(null)} onSaved={onChanged} />
    </Card>
  );
}

/** Corriger le nom d'un compte : prénom et nom officiels, que la personne ne pourra plus changer. */
function NameSheet({ person, onClose, onSaved }: { person: any; onClose: () => void; onSaved: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [lock, setLock] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!person) return;
    // Pré-remplit avec le nom actuel : premier mot = prénom, le reste = nom.
    const parts = (person.full_name ?? "").trim().split(/\s+/).filter(Boolean);
    setFirst(parts[0] ?? "");
    setLast(parts.slice(1).join(" "));
    setLock(true);
    setError(null);
  }, [person]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!first.trim()) return setError("Le prénom est obligatoire.");
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc("admin_set_name", { p_user: person.user_id, p_first: first.trim(), p_last: last.trim(), p_lock: lock });
    setBusy(false);
    if (error) return setError(error.message);
    toast(`Nom enregistré : ${first.trim()} ${last.trim()}`.trim());
    onClose();
    onSaved();
  }

  return (
    <Sheet open={!!person} onClose={onClose} title="Corriger le nom">
      {person && (
        <form onSubmit={save} className="flex flex-col gap-4">
          <p className="text-[14px] text-muted">
            Compte {person.email}. Nom actuel : <strong className="text-ink">{person.full_name || "aucun"}</strong>
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Prénom">
              <input className={inputClass} value={first} onChange={(e) => setFirst(e.target.value)} autoComplete="off" autoFocus />
            </Field>
            <Field label="Nom">
              <input className={inputClass} value={last} onChange={(e) => setLast(e.target.value)} autoComplete="off" />
            </Field>
          </div>
          <Switch checked={lock} onChange={setLock} label="Empêcher la personne de le modifier" />
          <ErrorText error={error} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={busy}>
              {busy ? "Enregistrement…" : "Enregistrer le nom"}
            </Button>
            <Button variant="link" type="button" onClick={onClose}>
              Annuler
            </Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}

const normalize = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

const ROLE_NAMES: Record<string, string> = { president: "présidence", bureau: "bureau", membre: "membre" };

function PersonRow({ person, orgs, onAdd, onCreateOrg, onRename }: { person: any; orgs: any[]; onAdd: (p: any, orgId: string, role: string) => void; onCreateOrg: () => void; onRename: () => void }) {
  const mine: any[] = person.orgs ?? [];
  const others = orgs.filter((o) => !mine.some((m) => m.id === o.id));
  // Pré-sélectionne l'asso dont le nom apparaît dans le message de la personne.
  const guess = others.find((o) => person.message && normalize(person.message).includes(normalize(o.name)));
  const [org, setOrg] = useState(guess?.id ?? others[0]?.id ?? "");
  const [role, setRole] = useState("membre");
  return (
    <div className="flex flex-col gap-2 border-t border-rule pt-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Avatar person={{ full_name: person.full_name || person.email }} size={34} />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold">
            {person.full_name || "Nom pas encore renseigné"}
            {person.name_locked && <span className="ml-2 rounded-full bg-paper px-2 py-0.5 text-[11px] font-bold text-muted">Nom officiel</span>}
          </p>
          <p className="text-[13px] text-muted">
            {person.email}{" "}
            <button type="button" onClick={onRename} className="ml-1 font-bold text-ink underline decoration-brand decoration-2 underline-offset-4">
              Corriger le nom
            </button>
          </p>
        </div>
        {mine.length === 0 && <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-[12px] font-bold text-brand-ink">En attente</span>}
        <span className="text-[12px] text-muted">Compte créé le {new Date(person.created_at).toLocaleDateString("fr-FR")}</span>
      </div>
      <p className="text-[14px]">
        {mine.length === 0 ? "Dans aucune asso" : `Dans : ${mine.map((m) => `${m.name} (${ROLE_NAMES[m.role] ?? m.role})`).join(", ")}`}
      </p>
      {person.requested_at && (
        <div className="rounded-md border-l-4 border-brand bg-brand-soft/60 px-3 py-2">
          <p className="text-[12px] font-bold text-brand-ink">Demande du {new Date(person.requested_at).toLocaleDateString("fr-FR")}</p>
          <p className="whitespace-pre-line text-[14px]">{person.message ? `« ${person.message} »` : "Pas de message."}</p>
        </div>
      )}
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
          {(person.orgs?.length ?? 0) === 0 && (
            <Button variant="link" onClick={onCreateOrg}>
              Son asso n'existe pas ? Créer l'asso
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- Vacances scolaires (pour les alternants) ----------

function HolidaysSection() {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const [list, setList] = useState<any[]>([]);
  const [label, setLabel] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("school_holidays").select("*").order("starts_on");
    setList(data ?? []);
  }, [supabase]);
  useEffect(() => {
    load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim() || !from || !to) return setError("Indique un nom et les deux dates.");
    if (to < from) return setError("La date de fin est avant la date de début.");
    const { error } = await supabase.from("school_holidays").insert({ label: label.trim(), starts_on: from, ends_on: to });
    if (error) return setError(error.message);
    setLabel("");
    setFrom("");
    setTo("");
    setError(null);
    toast("Vacances ajoutées");
    load();
  }

  async function remove(id: string) {
    const { error } = await supabase.from("school_holidays").delete().eq("id", id);
    if (error) return toast(error.message, "error");
    toast("Vacances retirées");
    load();
  }

  const today = new Date().toISOString().slice(0, 10);
  const fmt = (d: string) => new Date(`${d}T12:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="text-[17px] font-bold">Vacances scolaires</h2>
      <p className="text-[14px] text-muted">
        Facultatif : Hermes repère déjà les vacances dans l'emploi du temps de chaque alternant (semaines sans cours, périodes notées « vacances »). Ajoute ici seulement une période que les emplois du temps ne montrent pas, valable pour toute l'école.
      </p>
      {list.length === 0 && <p className="text-[14px] text-muted">Aucune période pour l'instant.</p>}
      {list.map((h) => (
        <div key={h.id} className={cn("flex flex-wrap items-center gap-2 border-t border-rule pt-2.5", h.ends_on < today && "opacity-60")}>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-bold">{h.label}</span>
            <span className="block text-[13px] text-muted">
              Du {fmt(h.starts_on)} au {fmt(h.ends_on)}
              {h.ends_on < today ? ", passé" : ""}
            </span>
          </span>
          <Button variant="link" className="text-[14px] text-late decoration-late" onClick={() => remove(h.id)}>
            Retirer
          </Button>
        </div>
      ))}
      <form onSubmit={add} className="grid gap-2 rounded-md bg-paper p-3.5 sm:grid-cols-[1.4fr_1fr_1fr_auto] sm:items-end">
        <Field label="Nom">
          <input className={inputClass} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Vacances d'hiver" />
        </Field>
        <Field label="Du">
          <input type="date" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="Au">
          <input type="date" className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Button type="submit" variant="secondary">
          Ajouter
        </Button>
      </form>
      <ErrorText error={error} />
    </Card>
  );
}

// ---------- Supprimer une asso (confirmation par le nom) ----------

function DeleteOrgSheet({ org, onClose, onDeleted }: { org: any; onClose: () => void; onDeleted: (name: string) => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTyped("");
    setError(null);
  }, [org?.id]);

  const ok = !!org && typed.trim().toLowerCase() === String(org.name).trim().toLowerCase();

  async function remove() {
    if (!ok) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.from("organizations").delete().eq("id", org.id);
    setBusy(false);
    if (error) return setError(error.message);
    onDeleted(org.name);
  }

  return (
    <Sheet open={!!org} onClose={onClose} title={`Supprimer ${org?.name ?? ""} ?`}>
      <div className="flex flex-col gap-4">
        <p className="text-[15px] leading-relaxed">
          Tout ce qui appartient à l'asso sera effacé : ses membres (leurs comptes restent, ils repassent en attente s'ils n'ont pas d'autre asso), ses pôles, ses missions et leurs rendus, ses
          événements, ses annonces et son bilan. <strong>C'est définitif.</strong>
        </p>
        <Field label={`Pour confirmer, tape le nom de l'asso : ${org?.name ?? ""}`}>
          <input className={inputClass} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" aria-label="Nom de l'asso à supprimer" />
        </Field>
        <ErrorText error={error} />
        <div className="flex flex-wrap gap-2">
          <Button variant="danger" disabled={!ok || busy} onClick={remove}>
            {busy ? "Suppression…" : "Supprimer définitivement"}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
