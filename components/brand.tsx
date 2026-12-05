/** Éléments de la marque : le logo et l'aile corail, découpée du logo. */

/** Aile corail du logo. Décorative. */
export function WingMark({ size = 48, className = "" }: { size?: number; className?: string }) {
  return <img src="/wing.png" alt="" aria-hidden="true" width={size} height={size} className={`shrink-0 select-none ${className}`} style={{ width: size, height: size }} />;
}

/** Le logo (icône de l'appli). */
export function Logo({ size = 36, className = "" }: { size?: number; className?: string }) {
  return <img src="/icon.svg" alt="" width={size} height={size} className={`shrink-0 rounded-[22%] ${className}`} style={{ width: size, height: size }} />;
}
