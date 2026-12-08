"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { PALETTE, isLate, isOpen } from "@/lib/format";

type OrgData = {
  loading: boolean;
  error: string | null;
  me: any;
  org: any;
  members: any[]; // org_members + profiles
  poles: any[];
  poleMembers: any[]; // pole_members + profiles
  missions: any[];
  assignees: any[]; // { mission_id, user_id, created_at }
  role: string | null; // president | bureau | membre (super admin => president)
  isSuper: boolean;
  isStaff: boolean;
  isPresident: boolean;
  respoPoles: string[];
  isRespo: boolean;
  profileById: Record<string, any>;
  missionById: Record<string, any>;
  assigneesOf: (missionId: string) => any[];
  childrenOf: (missionId: string) => any[];
  assignedAt: (missionId: string, userId?: string) => string | null;
  openCountOf: (userId: string) => number;
  lateCountOf: (userId: string) => number;
  canManage: (m: any) => boolean;
  canReview: (m: any) => boolean;
  colorOf: (m: any) => string;
  reload: () => Promise<void>;
  /** Messages non lus d'une tâche collaborative (pastilles). */
  unreadOf: (missionId: string) => { unread: number; mentioned: boolean } | null;
  refreshUnread: () => Promise<void>;
  /** Sondages et événements du canal qui attendent ma réponse. */
  channelTodo: number;
  /** Total pour l'onglet Messages : messages non lus + canal à répondre. */
  messagesBadge: number;
  /** Pastilles des autres onglets : ce qui attend une action. */
  todo: { missions: number; agenda: number; equipe: number };
};

const Ctx = createContext<OrgData | null>(null);

export function OrgProvider({ orgId, children }: { orgId: string; children: React.ReactNode }) {
  const supabase = useMemo(() => createClient(), []);
  const [state, setState] = useState({
    loading: true,
    error: null as string | null,
    me: null as any,
    org: null as any,
    members: [] as any[],
    poles: [] as any[],
    poleMembers: [] as any[],
    missions: [] as any[],
    assignees: [] as any[],
  });

  const [unread, setUnread] = useState<Record<string, { unread: number; mentioned: boolean }>>({});
  const [channelTodo, setChannelTodo] = useState(0);
  const [invitesTodo, setInvitesTodo] = useState(0);
  const refreshUnread = useCallback(async () => {
    // Invitations à des réunions de cette asso, sans réponse.
    supabase.auth.getSession().then(async ({ data: { session } }: any) => {
      const uid = session?.user?.id;
      if (!uid) return;
      const { data, error } = await supabase
        .from("event_attendees")
        .select("event_id, events!inner(org_id, ends_at)")
        .eq("user_id", uid)
        .eq("response", "attente")
        .eq("events.org_id", orgId)
        .gt("events.ends_at", new Date().toISOString());
      if (!error) setInvitesTodo((data ?? []).length);
    });
    supabase.rpc("channel_summary", { p_org: orgId }).then(({ data, error }: any) => {
      if (!error) setChannelTodo(data?.[0]?.todo ?? 0);
    });
    const { data, error } = await supabase.rpc("my_unread_chats", { p_org: orgId });
    if (error) return; // base pas encore à jour : pas de pastilles
    const map: Record<string, { unread: number; mentioned: boolean }> = {};
    for (const r of data ?? []) map[r.mission_id] = { unread: r.unread, mentioned: !!r.mentioned };
    setUnread(map);
  }, [orgId, supabase]);

  const reload = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      window.location.href = "/login";
      return;
    }
    const [meRes, orgRes, membersRes, polesRes, missionsRes] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).single(),
      supabase.from("organizations").select("*").eq("id", orgId).single(),
      supabase.from("org_members").select("id, user_id, role, profiles(id, full_name, email, avatar_url)").eq("org_id", orgId),
      supabase.from("poles").select("*").eq("org_id", orgId).order("position").order("created_at"),
      supabase.from("missions").select("*").eq("org_id", orgId).order("created_at", { ascending: false }),
    ]);

    if (orgRes.error) {
      setState((s) => ({ ...s, loading: false, error: "Cette asso est introuvable, ou tu n'en fais pas partie." }));
      return;
    }

    const poleIds = (polesRes.data ?? []).map((p: any) => p.id);
    const missionIds = (missionsRes.data ?? []).map((m: any) => m.id);
    const [pmRes, aRes] = await Promise.all([
      poleIds.length
        ? supabase.from("pole_members").select("id, pole_id, user_id, role, profiles(id, full_name, email, avatar_url)").in("pole_id", poleIds)
        : Promise.resolve({ data: [] as any[] }),
      missionIds.length
        ? supabase.from("mission_assignees").select("mission_id, user_id, created_at").in("mission_id", missionIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    try {
      localStorage.setItem("hermes-last-org", orgId);
    } catch {}

    setState({
      loading: false,
      error: null,
      me: meRes.data,
      org: orgRes.data,
      members: membersRes.data ?? [],
      poles: polesRes.data ?? [],
      poleMembers: (pmRes as any).data ?? [],
      missions: missionsRes.data ?? [],
      assignees: (aRes as any).data ?? [],
    });
  }, [orgId, supabase]);

  useEffect(() => {
    reload();
    refreshUnread();
  }, [reload, refreshUnread]);

  // Temps réel : les missions et leurs attributions se mettent à jour sans recharger.
  useEffect(() => {
    let timer: any;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => reload(), 250);
    };
    let unreadTimer: any;
    const unreadSoon = () => {
      clearTimeout(unreadTimer);
      unreadTimer = setTimeout(() => refreshUnread(), 400);
    };
    const channel = supabase
      .channel(`org-${orgId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "missions", filter: `org_id=eq.${orgId}` }, soon)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "mission_messages", filter: `org_id=eq.${orgId}` }, unreadSoon)
      .on("postgres_changes", { event: "*", schema: "public", table: "announcements", filter: `org_id=eq.${orgId}` }, unreadSoon)
      .subscribe();
    return () => {
      clearTimeout(timer);
      clearTimeout(unreadTimer);
      supabase.removeChannel(channel);
    };
  }, [orgId, reload, refreshUnread, supabase]);

  const value = useMemo<OrgData>(() => {
    const meId = state.me?.id;
    const isSuper = !!state.me?.is_super_admin;
    const myMembership = state.members.find((m) => m.user_id === meId);
    const role = isSuper ? "president" : myMembership?.role ?? null;
    const isPresident = role === "president";
    const isStaff = role === "president" || role === "bureau";
    const respoPoles = state.poleMembers.filter((pm) => pm.user_id === meId && pm.role === "respo").map((pm) => pm.pole_id);

    const profileById: Record<string, any> = {};
    for (const m of state.members) if (m.profiles) profileById[m.user_id] = m.profiles;
    for (const pm of state.poleMembers) if (pm.profiles) profileById[pm.user_id] = pm.profiles;
    if (state.me) profileById[state.me.id] = state.me;

    const missionById: Record<string, any> = {};
    state.missions.forEach((m, i) => {
      missionById[m.id] = m;
    });
    const byMission: Record<string, any[]> = {};
    for (const a of state.assignees) (byMission[a.mission_id] ??= []).push(a);
    const children: Record<string, any[]> = {};
    for (const m of state.missions) if (m.parent_id) (children[m.parent_id] ??= []).push(m);
    for (const k of Object.keys(children)) children[k].sort((a, b) => a.created_at.localeCompare(b.created_at));

    // Travail personnel : on ne compte pas les missions de pôle elles-mêmes (elles se découpent).
    const isWork = (m: any) => m && !(m.target_type === "pole" && !m.parent_id);

    return {
      ...state,
      role,
      isSuper,
      isStaff,
      isPresident,
      respoPoles,
      isRespo: respoPoles.length > 0,
      profileById,
      missionById,
      assigneesOf: (missionId) =>
        (byMission[missionId] ?? []).map((a) => profileById[a.user_id] ?? { id: a.user_id, full_name: "Membre" }),
      childrenOf: (missionId) => children[missionId] ?? [],
      assignedAt: (missionId, userId) => {
        const list = byMission[missionId] ?? [];
        const a = userId ? list.find((x) => x.user_id === userId) : list.slice().sort((x, y) => x.created_at.localeCompare(y.created_at))[0];
        return a?.created_at ?? missionById[missionId]?.created_at ?? null;
      },
      openCountOf: (userId) =>
        state.assignees.filter((a) => a.user_id === userId && isWork(missionById[a.mission_id]) && isOpen(missionById[a.mission_id].status)).length,
      lateCountOf: (userId) =>
        state.assignees.filter((a) => a.user_id === userId && isWork(missionById[a.mission_id]) && isLate(missionById[a.mission_id])).length,
      canManage: (m) => isStaff || (!!m?.pole_id && respoPoles.includes(m.pole_id)) || (!!m?.is_personal && m.created_by === meId),
      canReview: (m) =>
        !!m &&
        m.status === "rendu" &&
        (isStaff || (!!m.parent_id && !!m.pole_id && respoPoles.includes(m.pole_id)) || (!m.parent_id && m.created_by === meId)),
      colorOf: (m) => m?.color || PALETTE[Math.abs(hashId(m?.id ?? "")) % PALETTE.length],
      reload,
      unreadOf: (missionId) => unread[missionId] ?? null,
      refreshUnread,
      channelTodo,
      messagesBadge: Object.values(unread).reduce((n, u) => n + u.unread, 0) + channelTodo,
      todo: (() => {
        const canManageM = (m: any) => isStaff || (!!m?.pole_id && respoPoles.includes(m.pole_id)) || (!!m?.is_personal && m.created_by === meId);
        const mine = state.assignees.filter((a) => a.user_id === meId).map((a) => missionById[a.mission_id]).filter(isWork);
        // Missions : en retard ou à corriger chez moi, plus les rendus que je dois valider.
        const myTodo = mine.filter((m) => m.status === "a_revoir" || isLate(m)).length;
        const toReview = state.missions.filter(
          (m) => m.status === "rendu" && (isStaff || (!!m.parent_id && !!m.pole_id && respoPoles.includes(m.pole_id)) || (!m.parent_id && m.created_by === meId))
        ).length;
        // Équipe : missions sans personne que je peux confier (comme « À confier »).
        const toAssign =
          isStaff || respoPoles.length
            ? state.missions.filter(
                (m) =>
                  isOpen(m.status) &&
                  !(byMission[m.id]?.length) &&
                  canManageM(m) &&
                  !m.is_personal &&
                  (m.parent_id ? true : m.target_type === "person")
              ).length
            : 0;
        return { missions: myTodo + toReview, agenda: invitesTodo, equipe: toAssign };
      })(),
    };
  }, [state, reload, unread, refreshUnread, channelTodo, invitesTodo]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function hashId(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

export function useOrg() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useOrg hors OrgProvider");
  return v;
}
