"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { OrgProvider, useOrg } from "@/lib/org-context";
import { Bell, useUnreadCount } from "@/components/bell";
import { Logo } from "@/components/brand";
import { Avatar, Icon, Loading, cn } from "@/components/ui";
import { personName } from "@/lib/format";

export default function OrgLayout({ children }: { children: React.ReactNode }) {
  const { id } = useParams<{ id: string }>();
  return (
    <OrgProvider orgId={id}>
      <Shell>{children}</Shell>
    </OrgProvider>
  );
}

type NavItem = { href: string; label: string; icon: string; match: (p: string) => boolean; badge?: number };

function Shell({ children }: { children: React.ReactNode }) {
  const o = useOrg();
  const pathname = usePathname();
  const unread = useUnreadCount();

  if (o.loading) return <Loading />;
  if (o.error || !o.org) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-[16px]">{o.error ?? "Cette asso est introuvable."}</p>
        <Link href="/home?choisir=1" className="font-bold underline">
          Revenir à mes assos
        </Link>
      </div>
    );
  }

  const base = `/org/${o.org.id}`;
  const canTeam = o.isStaff || o.isRespo;
  const is = (seg: string) => (p: string) => p === `${base}/${seg}` || p.startsWith(`${base}/${seg}/`);
  const missionsMatch = (p: string) => is("missions")(p) || is("mission")(p);
  const messagesMatch = (p: string) => is("messages")(p) || is("annonces")(p);

  // Ordinateur : barre latérale complète.
  const side: NavItem[] = [
    ...(canTeam ? [{ href: `${base}/equipe`, label: "Organigramme", icon: "organigramme", match: is("equipe"), badge: o.todo.equipe }] : []),
    { href: `${base}/missions`, label: "Missions", icon: "missions", match: missionsMatch, badge: o.todo.missions },
    { href: `${base}/messages`, label: "Messages", icon: "chat", match: messagesMatch, badge: o.messagesBadge },
    { href: `${base}/agenda`, label: "Agenda", icon: "agenda", match: is("agenda"), badge: o.todo.agenda },
    ...(!canTeam ? [{ href: `${base}/equipe`, label: "Équipe", icon: "equipe", match: is("equipe") }] : []),
    ...(o.isStaff ? [{ href: `${base}/bilan`, label: "Bilan", icon: "bilan", match: is("bilan") }] : []),
    ...(o.isPresident ? [{ href: `${base}/reglages`, label: "Réglages", icon: "reglages", match: is("reglages") }] : []),
  ];
  // Téléphone : cinq onglets au plus.
  // Téléphone : Missions, Messages (canal + discussions), Agenda, Équipe. Le bilan reste sur ordinateur et dans Missions.
  const tabs: NavItem[] = [
    { href: `${base}/missions`, label: "Missions", icon: "missions", match: (p: string) => missionsMatch(p) || is("bilan")(p), badge: o.todo.missions },
    { href: `${base}/messages`, label: "Messages", icon: "chat", match: messagesMatch, badge: o.messagesBadge },
    { href: `${base}/agenda`, label: "Agenda", icon: "agenda", match: is("agenda"), badge: o.todo.agenda },
    { href: `${base}/equipe`, label: "Équipe", icon: "equipe", match: is("equipe"), badge: o.todo.equipe },
  ];

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-[264px] shrink-0 flex-col gap-1.5 bg-ink px-4 py-5 text-white lg:flex">
        <Link href="/home?choisir=1" className="flex items-center gap-2.5 px-2 pb-3 font-display text-[28px]">
          <Logo size={38} />
          Hermes
        </Link>
        <Link
          href="/home?choisir=1"
          className="mb-3 flex min-h-12 items-center justify-between gap-2 rounded-md bg-ink-2/70 px-3 text-[15px] font-bold hover:bg-ink-2"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: o.org.color }} />
            <span className="truncate">{o.org.name}</span>
          </span>
          <span className="shrink-0 text-[13px] font-medium text-ink-muted">Changer d'asso</span>
        </Link>
        <nav aria-label="Menu" className="flex flex-col gap-1">
          {side.map((t) => {
            const on = t.match(pathname);
            return (
              <Link
                key={t.href}
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center gap-3 rounded-md px-3 text-[15px]",
                  on ? "bg-ink-2 font-bold text-white shadow-[inset_3px_0_0_#FF6B3D]" : "font-medium text-ink-muted hover:bg-ink-2 hover:text-white"
                )}
              >
                <Icon name={t.icon} size={20} />
                {t.label}
                {!!t.badge && (
                  <span className="ml-auto rounded-full bg-brand px-2 py-0.5 text-[12px] font-bold text-ink" aria-label={`${t.badge} à faire`}>
                    {t.badge > 9 ? "9+" : t.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto flex flex-col gap-1 border-t border-[#33426B] pt-3">
          <Link href="/notifications" className="flex min-h-11 items-center gap-3 rounded-md px-3 text-[15px] font-medium text-ink-muted hover:bg-ink-2 hover:text-white">
            <Icon name="bell" size={20} />
            Notifications
            {unread > 0 && <span className="ml-auto rounded-full bg-brand px-2 py-0.5 text-[12px] font-bold text-ink">{unread}</span>}
          </Link>
          <Link href="/compte" className="flex min-h-12 items-center gap-3 rounded-md px-2 hover:bg-ink-2">
            <Avatar person={o.me} size={36} inverted />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-bold">{personName(o.me)}</span>
              <span className="block text-[13px] text-ink-muted">Mon compte</span>
            </span>
          </Link>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between bg-ink px-4 pt-[max(env(safe-area-inset-top),10px)] text-white lg:hidden">
          <Link href="/home?choisir=1" className="flex min-h-11 items-center gap-2 text-[14px] font-semibold text-ink-muted">
            <Logo size={26} />
            Hermes · {o.org.name}
          </Link>
          <div className="flex items-center gap-1">
            {o.isStaff && (
              <Link href={`${base}/bilan`} aria-label="Bilan" className="grid h-11 w-11 place-items-center rounded-full text-white hover:bg-ink-2">
                <Icon name="bilan" size={22} />
              </Link>
            )}
            <Bell onInk />
            <Link href="/compte" aria-label="Mon compte" className="flex h-11 w-11 items-center justify-center">
              <Avatar person={o.me} size={34} inverted />
            </Link>
          </div>
        </div>

        <main className="flex-1 pb-[calc(84px+env(safe-area-inset-bottom))] lg:pb-10">{children}</main>

        <nav
          aria-label="Onglets"
          className="fixed inset-x-0 bottom-0 z-40 grid bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-1px_0_#E3E7EF,0_-8px_24px_rgba(20,33,61,.06)] lg:hidden"
          style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        >
          {tabs.map((t) => {
            const on = t.match(pathname);
            return (
              <Link
                key={t.href}
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={cn("flex min-h-16 flex-col items-center justify-center gap-1 text-[12px]", on ? "font-bold text-ink" : "font-medium text-muted")}
              >
                <span className={cn("relative flex h-8 w-14 items-center justify-center rounded-full transition-colors", on ? "bg-brand-soft text-brand-ink" : "")}>
                  <Icon name={t.icon} />
                  {!!t.badge && (
                    <span
                      className="absolute -top-1 right-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand px-1 text-[11px] font-bold leading-none text-ink ring-2 ring-white"
                      aria-label={`${t.badge} à faire`}
                    >
                      {t.badge > 9 ? "9+" : t.badge}
                    </span>
                  )}
                </span>
                {t.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
