import { Plus } from "lucide-react";
import { SectionHeading } from "@/components/section-heading";
import { faqItems } from "@/lib/faq";

export function Faq() {
  return (
    <section id="faq" className="scroll-mt-24 border-t border-white/[0.06] py-20 sm:py-28">
      <div className="container-page grid gap-12 lg:grid-cols-[0.72fr_1.28fr]">
        <div className="reveal">
          <SectionHeading
            eyebrow="FAQ"
            title="在开始之前，你可能想知道"
            description="如果这里没有答案，欢迎在 GitHub 提 Issue。"
          />
        </div>
        <div className="reveal divide-y divide-white/[0.06] border-y border-white/[0.06]">
          {faqItems.map((item) => (
            <details key={item.question} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center gap-4 text-[13px] font-medium text-white/75 transition hover:text-white [&::-webkit-details-marker]:hidden">
                <span className="flex-1">{item.question}</span>
                <Plus className="size-4 shrink-0 text-white/25 transition duration-200 group-open:rotate-45" />
              </summary>
              <p className="faq-answer mt-3 max-w-2xl pr-8 text-[12.5px] leading-6 text-white/50">{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
