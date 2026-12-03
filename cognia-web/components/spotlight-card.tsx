"use client";

import { useRef, type PointerEvent, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  className?: string;
};

export function SpotlightCard({ children, className = "" }: Props) {
  const ref = useRef<HTMLElement>(null);

  function handleMove(event: PointerEvent<HTMLElement>) {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    ref.current.style.setProperty("--spot-x", `${event.clientX - rect.left}px`);
    ref.current.style.setProperty("--spot-y", `${event.clientY - rect.top}px`);
  }

  return (
    <article
      ref={ref}
      onPointerMove={handleMove}
      className={`group relative overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.022] transition duration-300 hover:-translate-y-0.5 hover:border-white/[0.15] hover:bg-white/[0.04] hover:shadow-[0_24px_70px_-40px_rgba(120,150,230,0.55)] ${className}`}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#a8c0ff]/50 to-transparent opacity-0 transition-opacity duration-500 group-hover:opacity-100"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover:opacity-100"
        style={{
          background:
            "radial-gradient(340px circle at var(--spot-x, 50%) var(--spot-y, 50%), rgba(168,192,255,0.13), transparent 68%)",
        }}
      />
      <div className="relative">{children}</div>
    </article>
  );
}
