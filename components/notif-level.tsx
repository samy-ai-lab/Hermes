"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/providers";
import { Segmented } from "@/components/ui";

export type NotifLevel = "discret" | "normal" | "insistant";

const LEVELS: { value: NotifLevel; label: string; text: string }[] = [
  {
    value: "discret",
    label: "Discret",
    text: "Sur le téléphone : seulement quand on reçoit une mission et quand un rendu attend une validation. Aucun rappel d'échéance.",
  },
  {
    value: "normal",
    label: "Normal",
    text: "Missions, rendus, annonces, et rappels 2 jours avant, le jour même, puis pendant 3 jours de retard.",
  },
  {
    value: "insistant",
    label: "Insistant",
    text: "En plus : rappels 5 jours avant et la veille, puis chaque jour tant que la mission est en retard. Le bureau est prévenu 3 jours de suite.",
  },
];

/**
 * Insistance des notifications d'une asso, réglée par la présidence ou le super admin.
 * Chacun garde ses propres réglages (et le mode incognito) dans « Mon compte ».
 */
export function NotifLevelPicker({ orgId, value, onSaved }: { orgId: string; value: NotifLevel | null | undefined; onSaved?: (v: NotifLevel) => void }) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const [level, setLevel] = useState<NotifLevel>(value ?? "normal");
  useEffect(() => setLevel(value ?? "normal"), [value]);

  async function pick(v: NotifLevel) {
    const before = level;
    setLevel(v);
    const { error } = await supabase.rpc("set_org_notif_level", { p_org: orgId, p_level: v });
    if (error) {
      setLevel(before);
      return toast(error.message, "error");
    }
    toast(`Notifications : ${LEVELS.find((l) => l.value === v)?.label.toLowerCase()}`);
    onSaved?.(v);
  }

  return (
    <div className="flex flex-col gap-2">
      <Segmented label="Insistance des notifications" value={level} onChange={pick} options={LEVELS.map(({ value, label }) => ({ value, label }))} />
      <p className="text-[14px] text-muted">{LEVELS.find((l) => l.value === level)?.text}</p>
    </div>
  );
}
