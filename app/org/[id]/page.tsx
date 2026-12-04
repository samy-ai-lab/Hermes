"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useOrg } from "@/lib/org-context";
import { Loading } from "@/components/ui";

/** Écran d'arrivée : l'organigramme pour le bureau et les respos sur ordinateur, les missions sinon. */
export default function OrgHome() {
  const o = useOrg();
  const router = useRouter();
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)").matches;
    router.replace(`/org/${o.org.id}/${desktop && (o.isStaff || o.isRespo) ? "equipe" : "missions"}`);
  }, [o.org.id, o.isStaff, o.isRespo, router]);
  return <Loading />;
}
