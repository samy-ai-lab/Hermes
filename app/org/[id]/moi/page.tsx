"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useOrg } from "@/lib/org-context";
import { Loading } from "@/components/ui";

// Ancienne adresse de la V1 : « Mes missions » est maintenant l'onglet Missions.
export default function OldMine() {
  const o = useOrg();
  const router = useRouter();
  useEffect(() => router.replace(`/org/${o.org.id}/missions`), [o.org.id, router]);
  return <Loading />;
}
