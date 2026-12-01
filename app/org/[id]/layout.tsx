"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { OrgProvider, useOrg } from "@/lib/org-context";
import { Bell } from "@/components/bell";

export default function OrgLayout({ children }: { children: React.ReactNode }) {
  const { id } = useParams<{ id: string }>();
  return (
    <OrgProvider orgId={id}>
      <Shell>{children}</Shell>
    </OrgProvider>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const { loading, error, org, isStaff, isRespo, isPresident, role } = useOrg();
  const pathname = usePathname();

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-slate-500">
        <span className="animate-pulse">Chargement…</span>
      </div>
    );
  }
  if (error || !org) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 p-6 text-center">
        <p>{error ?? "Asso introuvable."}</p>
        <Link href="/home" className="text-indigo-600">
          ← Retour à l'accueil
        </Link>
      </div>
    );
  }

  const base = `/org/${org.id}`;
  const tabs = [
    ...(isStaff || isRespo ? [{ href: base, label: "Équipe", icon: "👥" }] : []),
    ...(isStaff || isRespo ? [{ href: `${base}/missions`, label: "Missions", icon: "🎯" }] : []),
    { href: `${base}/moi`, label: "Mes missions", icon: "✅" },
    ...(isStaff ? [{ href: `${base}/bilan`, label: "Bilan", icon: "📊" }] : []),
    ...(isPresident ? [{ href: `${base}/reglages`, label: "Réglages", icon: "⚙️" }] : []),
  ];

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur pt-[env(safe-area-inset-top)] dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
          <Link href="/home" className="rounded-full p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Accueil">
            ←
          </Link>
          <span className="h-7 w-7 rounded-lg" style={{ background: org.color }} />
          <div className="flex-1 leading-tight">
            <p className="font-semibold">{org.name}</p>
            {role && <p className="text-xs text-slate-500">{roleText(role, isRespo)}</p>}
          </div>
          <nav className="hidden gap-1 md:flex">
            {tabs.map((t) => (
              <Link
                key={t.href}
                href={t.href}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                  pathname === t.href ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                {t.label}
              </Link>
            ))}
          </nav>
          <Bell />
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-4 md:pb-10">{children}</main>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden dark:border-slate-800 dark:bg-slate-950/95">
        <div className="flex">
          {tabs.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${
                pathname === t.href ? "text-indigo-600 dark:text-indigo-400" : "text-slate-500"
              }`}
            >
              <span className="text-lg leading-none">{t.icon}</span>
              {t.label}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}

function roleText(role: string, isRespo: boolean) {
  const r = role === "president" ? "Président·e" : role === "bureau" ? "Bureau" : "Membre";
  return isRespo && role === "membre" ? "Respo de pôle" : isRespo ? `${r} · Respo` : r;
}
