"use client";

import { useRef, type PointerEvent, type ReactNode } from "react";

export function TiltPreview({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);

  function handleMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || !inner.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width - 0.5;
    const py = (event.clientY - rect.top) / rect.height - 0.5;
    inner.current.style.setProperty("--tilt-x", `${(-py * 2.4).toFixed(2)}deg`);
    inner.current.style.setProperty("--tilt-y", `${(px * 3).toFixed(2)}deg`);
  }

  function reset() {
    if (!inner.current) return;
    inner.current.style.setProperty("--tilt-x", "0deg");
    inner.current.style.setProperty("--tilt-y", "0deg");
  }

  return (
    <div className="tilt-stage" onPointerMove={handleMove} onPointerLeave={reset}>
      <div ref={inner} className="tilt-inner">
        {children}
      </div>
    </div>
  );
}
