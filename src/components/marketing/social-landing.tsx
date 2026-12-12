import Link from "next/link";
import { BarChart3, Camera, CalendarDays, MapPin, MessageCircle, ShieldCheck, Users, Video } from "lucide-react";
import { PageContainer } from "@/components/layout/page-container";
import { WaitlistForm } from "@/components/marketing/waitlist-form";
import { CollageFriends, CollageEvents, OUTLINE } from "@/features/auth/components/welcome-carousel";

/*
 * The landing page for Perqly's student social app (decided 10–12 Dec 2026).
 * Everything here describes what is being built: say so plainly, and never claim a feature is live.
 */

const hand = "var(--font-caveat), cursive";
const serif = "var(--font-fraunces), serif";

function InTheWorks() {
  return <span className="rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-800">In the works</span>;
}

export function SocialHero() {
  return (
    <section id="waitlist" className="scroll-mt-24 overflow-hidden bg-[#2A0F55] text-white">
      <PageContainer className="grid items-center gap-10 pt-24 pb-14 md:pt-36 md:pb-20 lg:grid-cols-[1.05fr_0.95fr]">
        <div>
          <p className="inline-flex rounded-full bg-white/10 px-4 py-1.5 text-sm font-semibold text-[#D6C3FF]">
            Coming in 2027 · starting at GCTU
          </p>
          <h1
            className="mt-6 text-[clamp(2.75rem,1.6rem+5vw,5.5rem)] leading-[0.95] font-black tracking-[-0.03em]"
            style={{ fontFamily: serif }}
          >
            Your campus,
            <br />
            in your pocket.
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-[#E4D8FF]">
            Perqly is becoming the social app for students in Ghana: posts, chats and campus events with people from your school. For
            university students, and SHS graduates getting ready for day one.
          </p>
          <div className="mt-8 max-w-md">
            <WaitlistForm
              source="hero"
              inverse
              label="Get an email when the new Perqly opens"
              note="One email when it's ready. Nothing else."
            />
          </div>
          <p className="mt-5 text-sm text-[#D6C3FF]">
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-white underline underline-offset-2">
              Sign in
            </Link>
          </p>
        </div>
        <div aria-hidden className="relative mx-auto h-[400px] w-[350px] max-[380px]:origin-top max-[380px]:scale-90">
          <CollageFriends />
        </div>
      </PageContainer>
    </section>
  );
}

const features = [
  {
    icon: MessageCircle,
    title: "Posts and feed",
    body: "Share what's happening on campus. Your feed has three views: For you, Following and My campus.",
  },
  { icon: Camera, title: "Photos", body: "Post photo sets from hall week, lectures and everything in between." },
  { icon: Video, title: "Short videos", body: "Quick clips from campus life, kept short so they load on any data plan." },
  { icon: BarChart3, title: "Polls", body: "Ask your campus anything, from the best study spot to the next hangout." },
  {
    icon: Users,
    title: "Friends and chats",
    body: "Follow anyone, add friends, and chat one-to-one or in groups. Strangers start with a message request.",
  },
  { icon: CalendarDays, title: "Campus events", body: "See what's on around your school and who's going." },
];

export function SocialFeatures() {
  return (
    <section id="features" aria-labelledby="features-title" className="py-14 sm:py-20 md:py-28">
      <PageContainer>
        <div className="max-w-2xl">
          <h2 id="features-title" className="font-display text-display-lg font-extrabold">
            What you&apos;ll do on Perqly
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-ink-600">
            We&apos;re building these now. They&apos;ll open in stages, starting at GCTU.
          </p>
        </div>
        <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(({ icon: Icon, title, body }) => (
            <li key={title} className="rounded-[1.25rem] bg-white p-6 ring-1 ring-ink-200">
              <div className="flex items-center justify-between">
                <span className="grid size-11 place-items-center rounded-xl bg-blue-50 text-blue-600">
                  <Icon className="size-5" aria-hidden />
                </span>
                <InTheWorks />
              </div>
              <h3 className="mt-5 text-lg font-bold text-ink-900">{title}</h3>
              <p className="mt-2 leading-relaxed text-ink-600">{body}</p>
            </li>
          ))}
        </ul>
      </PageContainer>
    </section>
  );
}

export function WhoItsFor() {
  return (
    <section id="who" aria-labelledby="who-title" className="bg-ink-50 py-14 sm:py-20 md:py-28">
      <PageContainer className="grid items-center gap-12 lg:grid-cols-[0.95fr_1.05fr]">
        <div aria-hidden className="relative mx-auto h-[400px] w-[350px] max-[380px]:origin-top max-[380px]:scale-90">
          <CollageEvents />
        </div>
        <div>
          <h2 id="who-title" className="font-display text-display-lg font-extrabold">
            Who it&apos;s for
          </h2>
          <div className="mt-8 grid gap-4">
            <div className="rounded-[1.25rem] bg-white p-6 ring-1 ring-ink-200">
              <h3 className="text-lg font-bold">University students</h3>
              <p className="mt-2 leading-relaxed text-ink-600">
                Students at any tertiary school in Ghana. Verify your school once and you get a school badge and full access.
              </p>
            </div>
            <div className="rounded-[1.25rem] bg-white p-6 ring-1 ring-ink-200">
              <h3 className="text-lg font-bold">SHS graduates on their way to university</h3>
              <p className="mt-2 leading-relaxed text-ink-600">
                Join early as a <strong className="font-semibold text-ink-900">Fresher</strong>, set up your profile and find your people
                before you arrive. Some features open once you&apos;re on campus and verified.
              </p>
            </div>
            <p className="text-sm text-ink-600">Perqly is for adults: you need to be 18 or older to join.</p>
          </div>
        </div>
      </PageContainer>
    </section>
  );
}

const steps = [
  { title: "Sign in", body: "Use your Google or Apple account. No password to remember." },
  { title: "Set up your profile", body: "Your name, a username and your school, or say you've just finished SHS." },
  { title: "Check in on campus", body: "When you're at school, Perqly checks your phone's location against your campus area once." },
  { title: "Get your school badge", body: "A Perqly admin reviews it and approves your badge." },
];

export function HowVerificationWorks() {
  return (
    <section id="verify" aria-labelledby="verify-title" className="py-14 sm:py-20 md:py-28">
      <PageContainer>
        <div className="max-w-2xl">
          <h2 id="verify-title" className="font-display text-display-lg font-extrabold">
            How joining works
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-ink-600">No ID cards to upload. You prove your school by being there.</p>
        </div>
        <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((step, n) => (
            <li key={step.title} className="rounded-[1.25rem] bg-white p-6 ring-1 ring-ink-200">
              <span className="grid size-9 place-items-center rounded-full bg-blue-600 font-bold text-white">{n + 1}</span>
              <h3 className="mt-4 text-lg font-bold">{step.title}</h3>
              <p className="mt-2 leading-relaxed text-ink-600">{step.body}</p>
            </li>
          ))}
        </ol>
        <div className="mt-6 flex items-start gap-3 rounded-[1.25rem] bg-blue-50 p-5 text-blue-900">
          <MapPin className="mt-0.5 size-5 shrink-0" aria-hidden />
          <p className="leading-relaxed">
            Your location is checked once, only with your permission. Perqly keeps just &ldquo;inside campus&rdquo; or
            &ldquo;outside&rdquo;, never your exact location, and deletes the check once it&apos;s reviewed.
          </p>
        </div>
      </PageContainer>
    </section>
  );
}

export function SafetySection() {
  const points = [
    "Report or block anyone, from any post, profile or chat.",
    "People you don't know can only send a message request. You choose whether to reply.",
    "Choose who sees each post: everyone, your campus or just friends.",
  ];
  return (
    <section aria-labelledby="safety-title" className="bg-[#2A0F55] py-14 text-white sm:py-20 md:py-24">
      <PageContainer className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
        <div>
          <ShieldCheck className="size-10 text-lime-400" aria-hidden />
          <h2 id="safety-title" className="mt-4 font-display text-display-md font-extrabold">
            Built to feel safe
          </h2>
        </div>
        <ul className="grid gap-3">
          {points.map((point) => (
            <li key={point} className="rounded-2xl bg-white/10 p-5 text-lg leading-relaxed">
              {point}
            </li>
          ))}
        </ul>
      </PageContainer>
    </section>
  );
}

export const socialFaqs = [
  {
    q: "Is Perqly free?",
    a: "Yes. Perqly is free to use.",
  },
  {
    q: "Can I use it now?",
    a: "Not yet. We're building the new social app and opening it in stages from 2027, starting at GCTU. Join the email list and we'll tell you when it opens.",
  },
  {
    q: "Who can join?",
    a: "Anyone 18 or older. Perqly is made for university students in Ghana and SHS graduates heading to university.",
  },
  {
    q: "How do I verify my school?",
    a: "While you're on campus, Perqly checks your phone's location against your school's campus area once, with your permission. An admin then approves your school badge. No ID card upload.",
  },
  {
    q: "What happens to my location?",
    a: "Perqly keeps only whether you were inside or outside the campus area, not your exact location, and deletes the check after it's reviewed.",
  },
  {
    q: "What happened to student discounts?",
    a: "Deals are paused while we build the social app. Nothing has been deleted, and they may come back later.",
  },
];

export function SocialFinalCta() {
  return (
    <section aria-labelledby="final-title" className="py-14 sm:py-20 md:py-28">
      <PageContainer>
        <div className="flex flex-col items-center rounded-[1.75rem] bg-[#2A0F55] px-6 py-14 text-center text-white">
          <p className="text-[26px] font-bold" style={{ fontFamily: serif }}>
            Your next
          </p>
          <p
            className="mt-1 text-[clamp(3rem,2rem+4vw,4.5rem)] leading-none font-black tracking-[-2px] text-[#1F2937]"
            style={{ fontFamily: serif, textShadow: OUTLINE }}
          >
            Friendship
          </p>
          <p
            id="final-title"
            className="mt-3 -rotate-3 rounded-[14px] bg-lime-400 px-5 pt-0.5 pb-1.5 text-[40px] leading-[1.1] font-bold text-[#1F2937]"
            style={{ fontFamily: hand }}
          >
            starts here
          </p>
          <div className="mt-10 flex w-full justify-center text-left">
            <WaitlistForm
              source="final"
              inverse
              label="Get an email when the new Perqly opens"
              note="One email when it's ready. Nothing else."
            />
          </div>
        </div>
      </PageContainer>
    </section>
  );
}
