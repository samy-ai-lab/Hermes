"use client";

import Link from "next/link";
import { Icon } from "@/components/ui";

/**
 * En-tête d'écran. Sur téléphone : bandeau bleu nuit (prolonge la barre du haut).
 * Sur ordinateur : titre sur le fond de page.
 */
export function PageHeader({
  title,
  subtitle,
  action,
  back,
  desktopTitle,
  desktopSubtitle,
  width = "",
}: {
  title: string;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  back?: { href: string; label: string };
  desktopTitle?: string;
  desktopSubtitle?: React.ReactNode;
  /** Largeur maximale du titre sur ordinateur, pour l'aligner sur le contenu (ex. "lg:max-w-4xl"). */
  width?: string;
}) {
  return (
    <>
      <header className="rounded-b-[28px] bg-ink px-5 pb-6 pt-1 text-white lg:hidden">
        {back && (
          <Link href={back.href} className="-ml-1 mb-1 flex min-h-11 w-fit items-center gap-1 text-[14px] font-semibold text-ink-muted">
            <Icon name="back" size={18} />
            {back.label}
          </Link>
        )}
        {/* Le titre garde toute la largeur ; les actions passent dessous si elles ne tiennent pas à côté. */}
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-3">
          <div className="min-w-[55%] flex-1">
            <h1 className="font-display text-[32px]">{title}</h1>
            {subtitle && <p className="mt-1.5 text-[15px] text-ink-muted">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      </header>
      <header className={`hidden items-end justify-between gap-4 px-8 pb-5 pt-7 lg:flex ${width}`}>
        <div className="min-w-0">
          {back && (
            <Link href={back.href} className="mb-2 inline-block text-[14px] font-semibold text-muted underline decoration-brand decoration-2 underline-offset-4">
              {back.label}
            </Link>
          )}
          <h1 className="font-display text-[40px]">{desktopTitle ?? title}</h1>
          {(desktopSubtitle ?? subtitle) && <p className="mt-2 text-[16px] text-muted">{desktopSubtitle ?? subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </header>
    </>
  );
}

/** Contenu d'écran, avec les marges du système. */
export function PageBody({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`flex flex-col gap-3 px-4 pb-6 pt-4 lg:gap-4 lg:px-8 lg:pt-0 ${className}`}>{children}</div>;
}
