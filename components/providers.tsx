"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";

type ToastKind = "ok" | "error";
type Toast = { id: number; text: string; kind: ToastKind };

const ToastCtx = createContext<(text: string, kind?: ToastKind) => void>(() => {});

/** Messages de confirmation et d'erreur : fixes en bas de l'écran, 4 secondes, sans décaler la page. */
export function useToast() {
  return useContext(ToastCtx);
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);

  const show = useCallback((text: string, kind: ToastKind = "ok") => {
    const id = next.current++;
    setToasts((t) => [...t.slice(-2), { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <ToastCtx.Provider value={show}>
        {children}
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-6"
        >
          <AnimatePresence>
            {toasts.map((t) => (
              <motion.div
                key={t.id}
                initial={{ opacity: 0, y: 16, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{ type: "spring", stiffness: 500, damping: 34 }}
                className={`pointer-events-auto flex max-w-md items-center gap-3 rounded-full py-2.5 pl-2.5 pr-5 text-[15px] font-semibold shadow-[0_10px_30px_rgba(20,33,61,.28)] ${
                  t.kind === "error" ? "bg-late text-white" : "bg-ink text-white"
                }`}
                role={t.kind === "error" ? "alert" : "status"}
              >
                <span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${t.kind === "error" ? "bg-white text-late" : "bg-brand text-ink"}`}>
                  {t.kind === "error" ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round"><path d="M12 6v8M12 18v.5" /></svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                  )}
                </span>
                {t.text}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </ToastCtx.Provider>
    </MotionConfig>
  );
}
