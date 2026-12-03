import type { ReactNode } from "react";

type Props = {
  eyebrow: string;
  title: ReactNode;
  description?: ReactNode;
  align?: "left" | "center";
};

export function SectionHeading({ eyebrow, title, description, align = "left" }: Props) {
  return (
    <div className={align === "center" ? "mx-auto max-w-2xl text-center" : "max-w-2xl"}>
      <div className="mb-4 flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.2em] text-[#a8c0ff]/80">
        <span className="size-1.5 rounded-full bg-[#a8c0ff] shadow-[0_0_12px_2px_rgba(168,192,255,0.55)]" />
        {eyebrow}
      </div>
      <h2 className="text-balance text-[30px] font-medium leading-[1.18] tracking-[-0.03em] text-white sm:text-[42px]">
        {title}
      </h2>
      {description ? (
        <p className="mt-4 text-[14px] leading-7 text-white/55 sm:text-[15px]">{description}</p>
      ) : null}
    </div>
  );
}
