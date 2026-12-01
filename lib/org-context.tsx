"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isOpen } from "@/lib/format";

type OrgData = {
  loading: boolean;
  error: string | null;
  me: any;
  org: any;
  members: any[]; // org_members + profile
  poles: any[];
  poleMembers: any[]; // pole_members + profile
  missions: any[];
  assignees: any[]; // { mission_id, user_id }
  role: string | null; // president | bureau | membre (super admin => president)
  isSuper: boolean;
  isStaff: boolean;
  isPresident: boolean;
  respoPoles: string[];
  isRespo: boolean;
  profileById: Record<string, any>;
  assigneesOf: (missionId: string) => any[];
  openCountOf: (userId: string) => number;
  canManage: (m: any) => boolean;
  reload: () => Promise<void>;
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
      supabase
        .from("org_members")
        .select("id, user_id, role, profiles(id, full_name, email, avatar_url)")
        .eq("org_id", orgId),
      supabase.from("poles").select("*").eq("org_id", orgId).order("position").order("created_at"),
      supabase.from("missions").select("*").eq("org_id", orgId).order("created_at", { ascending: false }),
    ]);

    if (orgRes.error) {
      setState((s) => ({ ...s, loading: false, error: "Asso introuvable ou accès refusé." }));
      return;
    }

    const poleIds = (polesRes.data ?? []).map((p: any) => p.id);
    const missionIds = (missionsRes.data ?? []).map((m: any) => m.id);
    const [pmRes, aRes] = await Promise.all([
      poleIds.length
        ? supabase
            .from("pole_members")
            .select("id, pole_id, user_id, role, profiles(id, full_name, email, avatar_url)")
            .in("pole_id", poleIds)
        : Promise.resolve({ data: [] as any[] }),
      missionIds.length
        ? supabase.from("mission_assignees").select("mission_id, user_id").in("mission_id", missionIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);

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
  }, [reload]);

  // Rafraîchit quand une mission change (temps réel).
  useEffect(() => {
    const channel = supabase
      .channel(`org-${orgId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "missions", filter: `org_id=eq.${orgId}` }, () =>
        reload()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [orgId, reload, supabase]);

  const value = useMemo<OrgData>(() => {
    const meId = state.me?.id;
    const isSuper = !!state.me?.is_super_admin;
    const myMembership = state.members.find((m) => m.user_id === meId);
    const role = isSuper ? "president" : myMembership?.role ?? null;
    const isPresident = role === "president";
    const isStaff = role === "president" || role === "bureau";
    const respoPoles = state.poleMembers
      .filter((pm) => pm.user_id === meId && pm.role === "respo")
      .map((pm) => pm.pole_id);

    const profileById: Record<string, any> = {};
    for (const m of state.members) if (m.profiles) profileById[m.user_id] = m.profiles;
    for (const pm of state.poleMembers) if (pm.profiles) profileById[pm.user_id] = pm.profiles;
    if (state.me) profileById[state.me.id] = state.me;

    const missionById: Record<string, any> = {};
    for (const m of state.missions) missionById[m.id] = m;

    return {
      ...state,
      role,
      isSuper,
      isStaff,
      isPresident,
      respoPoles,
      isRespo: respoPoles.length > 0,
      profileById,
      assigneesOf: (missionId: string) =>
        state.assignees
          .filter((a) => a.mission_id === missionId)
          .map((a) => profileById[a.user_id] ?? { id: a.user_id, full_name: "Membre" }),
      openCountOf: (userId: string) =>
        state.assignees.filter((a) => a.user_id === userId && missionById[a.mission_id] && isOpen(missionById[a.mission_id].status))
          .length,
      canManage: (m: any) => isStaff || (!!m?.pole_id && respoPoles.includes(m.pole_id)),
      reload,
    };
  }, [state, reload]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useOrg() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useOrg hors OrgProvider");
  return v;
}
