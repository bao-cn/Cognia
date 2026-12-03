"use client";

import { useEffect } from "react";

const REVEAL_SELECTOR = ".reveal, .reveal-item";

export function ScrollReveal() {
  useEffect(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(REVEAL_SELECTOR));
    if (!nodes.length) return;

    const show = (node: HTMLElement) => node.classList.add("is-visible");

    // Safari < 12.1 / old browsers: never leave content hidden.
    if (!("IntersectionObserver" in window)) {
      nodes.forEach(show);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          show(entry.target as HTMLElement);
          observer.unobserve(entry.target);
        }
      },
      {
        rootMargin: "0px 0px -10% 0px",
        threshold: 0.08,
      },
    );

    nodes.forEach((node) => observer.observe(node));

    return () => observer.disconnect();
  }, []);

  return null;
}
