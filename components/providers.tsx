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
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{ duration: 0.18 }}
                className={`pointer-events-auto max-w-md rounded-md px-4 py-3 text-[15px] font-semibold shadow-card ${
                  t.kind === "error" ? "bg-late text-white" : "bg-ink text-white"
                }`}
                role={t.kind === "error" ? "alert" : "status"}
              >
                {t.text}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </ToastCtx.Provider>
    </MotionConfig>
  );
}
