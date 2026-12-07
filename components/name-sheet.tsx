"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/providers";
import { Button, ErrorText, Field, Sheet, inputClass } from "@/components/ui";

/**
 * Changer le nom affiché d'une personne (prénom + nom officiels).
 * Réservé à la présidence d'une de ses assos et au super admin ; la personne ne peut plus le modifier elle-même.
 */
export function NameSheet({ person, onClose, onSaved }: { person: { user_id: string; full_name?: string | null; email?: string | null } | null; onClose: () => void; onSaved?: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!person) return;
    // Pré-remplit avec le nom actuel : premier mot = prénom, le reste = nom.
    const parts = (person.full_name ?? "").trim().split(/\s+/).filter(Boolean);
    setFirst(parts[0] ?? "");
    setLast(parts.slice(1).join(" "));
    setError(null);
  }, [person]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!person) return;
    if (!first.trim()) return setError("Le prénom est obligatoire.");
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc("set_member_name", { p_user: person.user_id, p_first: first.trim(), p_last: last.trim() });
    setBusy(false);
    if (error) return setError(error.message);
    toast(`Nom enregistré : ${`${first.trim()} ${last.trim()}`.trim()}`);
    onClose();
    onSaved?.();
  }

  return (
    <Sheet open={!!person} onClose={onClose} title="Changer le nom">
      {person && (
        <form onSubmit={save} className="flex flex-col gap-4">
          <p className="text-[14px] text-muted">
            {person.email ? `Compte ${person.email}. ` : ""}Nom actuel : <strong className="text-ink">{person.full_name || "aucun"}</strong>
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Prénom">
              <input className={inputClass} value={first} onChange={(e) => setFirst(e.target.value)} autoComplete="off" autoFocus />
            </Field>
            <Field label="Nom">
              <input className={inputClass} value={last} onChange={(e) => setLast(e.target.value)} autoComplete="off" />
            </Field>
          </div>
          <p className="text-[13px] text-muted">Ce nom apparaît partout dans Hermes. La personne ne pourra pas le modifier elle-même ; elle est prévenue du changement.</p>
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
