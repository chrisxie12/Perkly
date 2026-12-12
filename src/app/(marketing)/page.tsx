import { Faq } from "@/components/marketing/faq";
import {
  HowVerificationWorks,
  SafetySection,
  SocialFeatures,
  SocialFinalCta,
  SocialHero,
  WhoItsFor,
  socialFaqs,
} from "@/components/marketing/social-landing";

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: socialFaqs.map((item) => ({
    "@type": "Question",
    name: item.q,
    acceptedAnswer: { "@type": "Answer", text: item.a },
  })),
};

// Perqly as a student social app (Dec 2026 plan). The old discount sections are kept in
// components/marketing for when Deals return, but are not shown.
export default function HomePage() {
  return (
    <>
      <SocialHero />
      <SocialFeatures />
      <WhoItsFor />
      <HowVerificationWorks />
      <SafetySection />
      <Faq items={socialFaqs} intro="What students ask us about the new Perqly." />
      <SocialFinalCta />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd).replace(/</g, "\\u003c") }} />
    </>
  );
}
