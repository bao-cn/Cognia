import { Cta } from "@/components/cta";
import { Clients } from "@/components/clients";
import { Faq } from "@/components/faq";
import { Features } from "@/components/features";
import { Hero } from "@/components/hero";
import { SelfHost } from "@/components/self-host";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Workflow } from "@/components/workflow";
import { faqItems } from "@/lib/faq";
import { siteConfig } from "@/lib/site";

const jsonLd = [
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: siteConfig.name,
    alternateName: "Cognia 开源 RAG 知识库",
    description: siteConfig.description,
    url: siteConfig.url,
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "Knowledge Management",
    operatingSystem: "Web, Docker, Windows, macOS, Linux, Android, iOS",
    softwareVersion: siteConfig.version,
    license: "https://opensource.org/license/mit",
    codeRepository: siteConfig.github,
    downloadUrl: `${siteConfig.github}/releases`,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "CNY",
    },
    featureList: [
      "频道化知识库",
      "文档解析与 OCR",
      "向量检索与引用溯源",
      "OpenAI 兼容模型接入",
      "Ollama 本地模型",
      "Docker 自托管",
      "团队协作与权限",
      "桌面端与手机控制",
      "MCP OAuth 接入",
    ],
    author: {
      "@type": "Organization",
      name: "Cognia contributors",
      url: siteConfig.github,
    },
  },
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: siteConfig.name,
    url: siteConfig.url,
    inLanguage: "zh-CN",
    description: siteConfig.description,
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqItems.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  },
];

export default function HomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <SiteHeader />
      <main id="main">
        <Hero />
        <TechStrip />
        <Features />
        <Workflow />
        <Clients />
        <SelfHost />
        <Faq />
        <Cta />
      </main>
      <SiteFooter />
    </>
  );
}

function TechStrip() {
  const stack = ["Spring Boot", "Vue 3", "PostgreSQL + pgvector", "Redis", "S3 Object Storage", "Ollama", "Docker Compose"];
  return (
    <section className="reveal border-y border-white/[0.05] py-5" aria-label="技术栈">
      <div className="container-page flex items-center gap-6">
        <span className="hidden shrink-0 text-[10px] uppercase tracking-[0.18em] text-white/20 sm:inline">
          Built with
        </span>
        <div className="marquee-mask min-w-0 flex-1 overflow-hidden">
          <div className="marquee-track items-center">
            {[0, 1].map((group) => (
              <div
                key={group}
                aria-hidden={group === 1}
                className="flex shrink-0 items-center gap-8 pr-8 text-[10px] uppercase tracking-[0.16em] text-white/30"
              >
                {stack.map((item) => (
                  <span key={item} className="inline-flex items-center gap-3">
                    <span className="size-1 rounded-full bg-[#a8c0ff]/40" />
                    {item}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
