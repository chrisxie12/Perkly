"use client";

import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Sticky "Get Perqly" bar on phones. It appears after the hero and hides
 * again when the footer comes into view, so it never covers footer links.
 */
export function MobileCtaBar() {
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    const footer = document.querySelector("footer");
    let pastHero = false;
    let footerInView = false;
    const update = () => setVisible(pastHero && !footerInView);

    const onScroll = () => {
      pastHero = window.scrollY > window.innerHeight * 0.7;
      update();
    };
    const observer = new IntersectionObserver(([entry]) => {
      footerInView = entry.isIntersecting;
      update();
    });
    if (footer) observer.observe(footer);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, []);

  return (
    <div
      inert={!visible}
      className={cn(
        "fixed inset-x-0 bottom-0 z-30 px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] transition-transform duration-300 md:hidden",
        visible ? "translate-y-0" : "pointer-events-none translate-y-[calc(100%+1rem)]",
      )}
    >
      <div className="glass flex items-center gap-3 rounded-full py-2 pr-2 pl-5">
        <p className="flex-1 text-sm leading-snug text-ink-700">
          <span className="font-semibold text-ink-900">The new Perqly.</span> Coming in 2027.
        </p>
        <Link
          href="/#waitlist"
          className="inline-flex h-11 items-center rounded-full bg-blue-600 px-5 text-[0.9375rem] font-semibold text-white"
        >
          Get notified
        </Link>
      </div>
    </div>
  );
}
