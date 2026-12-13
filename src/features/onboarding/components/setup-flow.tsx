"use client";

import { useEffect, useState, useTransition, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { InstallButton } from "@/components/marketing/install-button";
import { PushToggle } from "@/features/account/components/push-toggle";
import {
  acceptGuidelines,
  addFriend,
  checkUsername,
  completeOnboarding,
  confirmAdult,
  loadPeople,
  saveBadges,
  saveIdentity,
  savePath,
  savePrivacy,
  type Person,
} from "../actions";
import { submitCampusCheck } from "../campus-actions";

export type CampusStart = {
  hasArea: boolean;
  status: "pending" | "approved" | "rejected" | null;
  reason: string | null;
  verified: boolean;
};

type Level = "L100" | "L200" | "L300" | "L400";
type Dm = "requests" | "following" | "friends";
export type SetupStart = {
  adult: boolean;
  displayName: string;
  username: string;
  path: "university" | "shs_graduate" | null;
  institutionId: string | null;
  level: Level | null;
  shsName: string;
  hallName: string;
  guidelines: boolean;
  dmPolicy: Dm;
  findable: boolean;
  suggest: boolean;
};

const STEPS = [
  "birthday",
  "profile",
  "where",
  "badges",
  "rules",
  "privacy",
  "campus",
  "people",
  "notifications",
  "install",
  "done",
] as const;
type Step = (typeof STEPS)[number] | "under18";
const COUNTED = 8;

const OUTLINE: CSSProperties = {
  textShadow:
    "3px 0 #fff,-3px 0 #fff,0 3px #fff,0 -3px #fff,2px 2px #fff,-2px 2px #fff,2px -2px #fff,-2px -2px #fff,0 6px 0 rgb(0 0 0 / .25)",
};
const serif = "font-[family-name:var(--font-fraunces)]";
const hand = "font-[family-name:var(--font-caveat)]";
const field =
  "h-[52px] w-full rounded-2xl border-0 bg-white px-4 text-base font-medium text-[#1F2937] outline-none focus-visible:ring-4 focus-visible:ring-lime-400";

function Sticker({ children, bg, fg, rotate }: { children: ReactNode; bg: string; fg: string; rotate: number }) {
  const o = fg === "#FFFFFF" || fg === "#D4FF00" ? "#1F2937" : "#FFFFFF";
  return (
    <span
      className="inline-block rounded-full border-4 border-white px-4 py-2 text-[20px] whitespace-nowrap shadow-[0_6px_0_rgb(0_0_0/.3)]"
      style={{
        background: bg,
        color: fg,
        transform: `rotate(${rotate}deg)`,
        fontFamily: "var(--font-fraunces), serif",
        fontWeight: 900,
        textShadow: `2px 0 ${o},-2px 0 ${o},0 2px ${o},0 -2px ${o}`,
      }}
    >
      {children}
    </span>
  );
}

function Header({ step, onBack }: { step: Step; onBack: (() => void) | null }) {
  const index = STEPS.indexOf(step as (typeof STEPS)[number]) + 1;
  const counted = index > 0 && index <= COUNTED;
  return (
    <div className="flex items-center gap-2.5">
      {onBack ? (
        <button
          type="button"
          aria-label="Back"
          onClick={onBack}
          className="flex size-11 items-center justify-center rounded-full text-white focus-visible:ring-2 focus-visible:ring-lime-400 focus-visible:outline-none"
        >
          <svg
            aria-hidden
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
      ) : (
        <span className="w-11" />
      )}
      {counted ? (
        <>
          <div
            role="progressbar"
            aria-label="Setup progress"
            aria-valuemin={1}
            aria-valuemax={COUNTED}
            aria-valuenow={index}
            className="flex flex-1 gap-1"
          >
            {Array.from({ length: COUNTED }, (_, i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full ${i < index ? "bg-lime-400" : "bg-[#4B2A8A]"}`} />
            ))}
          </div>
          <span className="w-11 text-right text-[13px] text-[#B9A6E8]">
            {index}/{COUNTED}
          </span>
        </>
      ) : (
        <span className="flex-1" />
      )}
    </div>
  );
}

function Title({ lead, big, tag, small = false }: { lead: string; big: string; tag: string; small?: boolean }) {
  return (
    <div className="mt-4 flex flex-col items-start">
      <p className={`${serif} text-[22px] font-bold text-[#D6C3FF]`}>{lead}</p>
      <h1
        className={`${serif} mt-0.5 font-black tracking-[-1.5px] text-[#1F2937] ${small ? "text-[38px] leading-[1.05]" : "text-[44px] leading-[1.02]"}`}
        style={OUTLINE}
      >
        {big}
      </h1>
      <p className={`${hand} mt-2.5 -rotate-3 rounded-xl bg-lime-400 px-3.5 pb-1 text-[28px] font-bold text-[#1F2937]`}>{tag}</p>
    </div>
  );
}

function Primary({
  children,
  onClick,
  disabled,
  type = "button",
  form,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  form?: string;
}) {
  return (
    <button
      type={type}
      form={form}
      onClick={onClick}
      disabled={disabled}
      className="h-14 w-full rounded-full bg-lime-400 text-base font-bold text-[#1F2937] focus-visible:ring-4 focus-visible:ring-white focus-visible:outline-none disabled:opacity-60"
    >
      {children}
    </button>
  );
}

function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-3 rounded-xl bg-white/10 px-4 py-3 text-sm font-semibold text-[#FFB396]">
      {message}
    </p>
  );
}

function Choice({
  selected,
  onClick,
  title,
  sub,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  title: string;
  sub: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={`rounded-[20px] border-[3px] p-4 ${selected ? "border-lime-400 bg-white text-[#1F2937]" : "border-transparent bg-[#3B1574] text-white"}`}
    >
      <button
        type="button"
        aria-pressed={selected}
        onClick={onClick}
        className="flex w-full flex-col gap-1.5 text-left focus-visible:outline-none"
      >
        <span className="text-lg font-bold">{title}</span>
        <span className={`text-sm leading-snug ${selected ? "text-[#4B5563]" : "text-[#D6C3FF]"}`}>{sub}</span>
      </button>
      {children}
    </div>
  );
}

function Toggle({ label, sub, on, onChange }: { label: string; sub: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex w-full items-center gap-3.5 rounded-[18px] bg-[#3B1574] px-4 py-3.5 text-left focus-visible:ring-2 focus-visible:ring-lime-400 focus-visible:outline-none"
    >
      <span className="flex flex-1 flex-col gap-0.5">
        <span className="text-base font-bold">{label}</span>
        <span className="text-[13px] leading-snug text-[#D6C3FF]">{sub}</span>
      </span>
      <span className={`relative h-[30px] w-[52px] shrink-0 rounded-full ${on ? "bg-lime-400" : "bg-[#4B2A8A]"}`}>
        <span className={`absolute top-[3px] size-6 rounded-full ${on ? "right-[3px] bg-[#1F2937]" : "left-[3px] bg-white"}`} />
      </span>
    </button>
  );
}

export function SetupFlow({
  start,
  schools,
  vapidPublicKey,
  campus,
  campusOnly = false,
}: {
  start: SetupStart;
  schools: { id: string; name: string; short_name: string }[];
  vapidPublicKey: string | null;
  campus: CampusStart;
  /** A finished account coming back just to check in on campus (from a notification or after a rejection). */
  campusOnly?: boolean;
}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>(
    campusOnly ? "campus" : start.adult ? (start.username ? (start.path ? "badges" : "where") : "profile") : "birthday",
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const [birthday, setBirthday] = useState({ day: "", month: "", year: "" });
  const [displayName, setDisplayName] = useState(start.displayName);
  const [username, setUsername] = useState(start.username);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [path, setPath] = useState(start.path ?? "university");
  const [institutionId, setInstitutionId] = useState(start.institutionId ?? schools[0]?.id ?? "");
  const [level, setLevel] = useState<Level | null>(start.level);
  const [shs, setShs] = useState(start.shsName);
  const [hall, setHall] = useState(start.hallName);
  const [dm, setDm] = useState<Dm>(start.dmPolicy);
  const [findable, setFindable] = useState(start.findable);
  const [suggest, setSuggest] = useState(start.suggest);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [added, setAdded] = useState<Record<string, string>>({});
  type CampusState = "idle" | "locating" | "denied" | "pending" | "outside" | "verified" | "rejected" | "error";
  const [campusState, setCampusState] = useState<CampusState>(
    campus.verified ? "verified" : campus.status === "pending" ? "pending" : campus.status === "rejected" ? "rejected" : "idle",
  );
  const [campusNote, setCampusNote] = useState<string | null>(campus.status === "rejected" ? campus.reason : null);
  const checkCampus = () => {
    if (!("geolocation" in navigator)) {
      setCampusState("error");
      setCampusNote("This browser can't share your location. Try Chrome or Safari on your phone.");
      return;
    }
    setCampusState("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        startTransition(async () => {
          const r = await submitCampusCheck(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
          if (r.ok) {
            setCampusState(r.status === "already_verified" ? "verified" : r.status);
            setCampusNote(null);
          } else {
            setCampusState("error");
            setCampusNote(r.message);
          }
        }),
      (err) => {
        setCampusState(err.code === err.PERMISSION_DENIED ? "denied" : "error");
        setCampusNote(err.code === err.PERMISSION_DENIED ? null : "We couldn't get your location. Step outside and try again.");
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  };

  const go = (next: Step) => {
    setError(null);
    setStep(next);
    window.scrollTo({ top: 0 });
  };
  const back = (to: Step) => () => go(to);
  const run = (work: () => Promise<{ ok: boolean; message?: string }>, next: Step) =>
    startTransition(async () => {
      const result = await work();
      if (result.ok) go(next);
      else if (result.message === "under_18") go("under18");
      else setError(result.message ?? "Try again.");
    });

  useEffect(() => {
    if (step !== "profile" || username.trim().length < 3) return;
    const t = setTimeout(async () => setAvailable(await checkUsername(username)), 400);
    return () => clearTimeout(t);
  }, [username, step]);

  useEffect(() => {
    if (step === "people" && people === null) loadPeople().then(setPeople);
  }, [step, people]);

  const shell = (children: ReactNode, footer: ReactNode, onBack: (() => void) | null) => (
    <div className="mx-auto flex min-h-dvh w-full max-w-[430px] flex-col px-5 pt-3 pb-7">
      <Header step={step} onBack={onBack} />
      {children}
      <div className="flex-1" />
      <div className="mt-8 space-y-1">{footer}</div>
    </div>
  );

  switch (step) {
    case "under18":
      return shell(
        <>
          <Title lead="Sorry," big="Not just yet" tag="see you at 18" />
          <p className="mt-8 text-base leading-relaxed text-[#E4D8FF]">
            Perqly is only for people 18 and older, so we can&apos;t set up your account. We haven&apos;t saved your birthday.
          </p>
        </>,
        <Link href="/" className="flex h-14 items-center justify-center rounded-full bg-lime-400 font-bold text-[#1F2937]">
          Back to the start
        </Link>,
        back("birthday"),
      );

    case "birthday": {
      const iso = `${birthday.year.padStart(4, "0")}-${birthday.month.padStart(2, "0")}-${birthday.day.padStart(2, "0")}`;
      const ready = birthday.year.length === 4 && birthday.month && birthday.day;
      return shell(
        <form
          id="birthday"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) run(() => confirmAdult(iso), "profile");
          }}
        >
          <Title lead="First things" big="When's your birthday?" tag="18+ only" />
          <div className="mt-7 grid grid-cols-[1fr_1fr_1.4fr] gap-2.5">
            {(
              [
                ["day", "Day", 2, "14"],
                ["month", "Month", 2, "03"],
                ["year", "Year", 4, "2006"],
              ] as const
            ).map(([key, label, max, hint]) => (
              <label key={key} className="flex flex-col gap-1.5 text-sm font-semibold">
                {label}
                <input
                  inputMode="numeric"
                  autoComplete={`bday-${key}`}
                  maxLength={max}
                  placeholder={hint}
                  value={birthday[key]}
                  onChange={(e) => setBirthday({ ...birthday, [key]: e.target.value.replace(/\D/g, "") })}
                  className={field}
                />
              </label>
            ))}
          </div>
          <p className="mt-3.5 text-sm leading-relaxed text-[#D6C3FF]">
            Perqly is for adults. We check your age once and don&apos;t keep your birthday.
          </p>
          <ErrorNote message={error} />
        </form>,
        <Primary type="submit" form="birthday" disabled={!ready || pending}>
          {pending ? "Checking…" : "Continue"}
        </Primary>,
        null,
      );
    }

    case "profile":
      return shell(
        <>
          <Title lead="Now the fun part" big="Make your profile" tag="say hi" />
          <p className="mt-5 text-sm leading-relaxed text-[#D6C3FF]">You can add a photo later from your profile.</p>
          <div className="mt-5 flex flex-col gap-3.5">
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Name people see
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                autoComplete="name"
                maxLength={60}
                className={field}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Username
              <input
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value.replace(/\s/g, "").toLowerCase());
                  setAvailable(null);
                }}
                autoCapitalize="none"
                autoCorrect="off"
                maxLength={25}
                placeholder="@yourname"
                className={`${field} ${available === false ? "ring-[3px] ring-orange-500" : ""}`}
                aria-describedby="username-hint"
              />
              <span
                id="username-hint"
                aria-live="polite"
                className={`text-[13px] ${available === false ? "text-[#FFB396]" : "text-lime-400"}`}
              >
                {available === true
                  ? "✓ Available"
                  : available === false
                    ? "That one's taken, or not allowed. Try another."
                    : "3 to 24 letters, numbers, dots or underscores."}
              </span>
            </label>
          </div>
          <ErrorNote message={error} />
        </>,
        <Primary
          disabled={pending || displayName.trim().length < 2 || username.length < 3}
          onClick={() => run(() => saveIdentity(displayName, username), "where")}
        >
          {pending ? "Saving…" : "Continue"}
        </Primary>,
        null,
      );

    case "where":
      return shell(
        <>
          <Title lead="Quick one" big="Where are you at?" tag="pick one" />
          <div className="mt-6 flex flex-col gap-3">
            <Choice
              selected={path === "university"}
              onClick={() => setPath("university")}
              title="At university"
              sub="Pick your school. You'll verify it on campus."
            >
              {path === "university" && (
                <label className="mt-3 block text-sm font-semibold text-[#1F2937]">
                  <span className="sr-only">Your school</span>
                  <select
                    value={institutionId}
                    onChange={(e) => setInstitutionId(e.target.value)}
                    className="h-12 w-full rounded-xl bg-[#F1F4F8] px-3 font-semibold"
                  >
                    {schools.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </Choice>
            <Choice
              selected={path === "shs_graduate"}
              onClick={() => setPath("shs_graduate")}
              title="Just finished SHS"
              sub="Join as a Fresher and find your people before day one."
            />
          </div>
          <ErrorNote message={error} />
        </>,
        <Primary disabled={pending} onClick={() => run(() => savePath(path, path === "university" ? institutionId : null), "badges")}>
          {pending ? "Saving…" : "Continue"}
        </Primary>,
        back("profile"),
      );

    case "badges": {
      const fresher = path === "shs_graduate";
      return shell(
        <>
          <Title lead="Make it yours" big="Pick your badges" tag="find your people" />
          <div aria-hidden className="mt-5 flex min-h-[72px] flex-wrap items-center justify-center gap-2.5">
            {fresher && (
              <Sticker bg="#FFD23F" fg="#2A0F55" rotate={-5}>
                Fresher
              </Sticker>
            )}
            {!fresher && level && (
              <Sticker bg="#FF6B35" fg="#FFFFFF" rotate={-6}>
                {level}
              </Sticker>
            )}
            {shs.trim() && (
              <Sticker bg="#1E5AA8" fg="#FFFFFF" rotate={4}>
                {shs.trim().slice(0, 14)}
              </Sticker>
            )}
            {!fresher && hall.trim() && (
              <Sticker bg="#6D28D9" fg="#D4FF00" rotate={-3}>
                {hall.trim().slice(0, 14)}
              </Sticker>
            )}
          </div>
          <div className="mt-2 flex flex-col gap-3.5">
            {!fresher && (
              <fieldset>
                <legend className="mb-2 text-sm font-semibold">Level</legend>
                <div className="flex gap-2">
                  {(["L100", "L200", "L300", "L400"] as const).map((l) => (
                    <button
                      key={l}
                      type="button"
                      aria-pressed={level === l}
                      onClick={() => setLevel(level === l ? null : l)}
                      className={`h-11 rounded-full px-4 text-[15px] font-bold ${level === l ? "bg-lime-400 text-[#1F2937]" : "border-2 border-[#6D4FA8] text-white"}`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Your SHS
              <input
                value={shs}
                onChange={(e) => setShs(e.target.value)}
                maxLength={80}
                placeholder="e.g. Presec, Wey Gey Hey, Achimota"
                className={field}
              />
            </label>
            {fresher ? (
              <p className="rounded-[18px] border-2 border-dashed border-[#6D4FA8] px-4 py-3.5 text-sm leading-snug text-[#D6C3FF]">
                <strong className="text-white">Level and hall</strong> unlock when you start uni and verify your school.
              </p>
            ) : (
              <label className="flex flex-col gap-1.5 text-sm font-semibold">
                Your hall or hostel
                <input value={hall} onChange={(e) => setHall(e.target.value)} maxLength={80} className={field} />
              </label>
            )}
          </div>
          <p className="mt-2.5 text-[13px] text-[#D6C3FF]">All optional. Matching badges show you schoolmates and hallmates.</p>
          <ErrorNote message={error} />
        </>,
        <Primary disabled={pending} onClick={() => run(() => saveBadges(fresher ? null : level, shs, fresher ? "" : hall), "rules")}>
          {pending ? "Saving…" : "Continue"}
        </Primary>,
        back("where"),
      );
    }

    case "rules":
      return shell(
        <>
          <Title lead="Before you jump in" big="House rules" tag="we look out for each other" />
          <ol className="mt-5 flex flex-col gap-2.5">
            {[
              ["Be kind", "Disagree all you like. No bullying, threats or hate."],
              ["Keep it consensual", "No nudes or sexual content, and never share anyone's photos without their OK."],
              ["Speak up", "Report anything that's wrong. Reports are private."],
            ].map(([t, s], i) => (
              <li key={t} className="flex items-start gap-3.5 rounded-[18px] bg-[#3B1574] px-4 py-3.5">
                <span
                  aria-hidden
                  className={`${serif} flex size-10 shrink-0 items-center justify-center rounded-xl bg-lime-400 text-xl font-black text-[#1F2937]`}
                >
                  {i + 1}
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="text-base font-bold">{t}</span>
                  <span className="text-[13px] leading-snug text-[#D6C3FF]">{s}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-3.5 text-[13px] leading-relaxed text-[#D6C3FF]">
            By tapping I&apos;m in you agree to the{" "}
            <Link href="/terms" className="font-bold text-white underline">
              terms
            </Link>{" "}
            and these house rules.
          </p>
          <ErrorNote message={error} />
        </>,
        <Primary disabled={pending} onClick={() => run(acceptGuidelines, "privacy")}>
          {pending ? "Saving…" : "I'm in"}
        </Primary>,
        back("badges"),
      );

    case "privacy":
      return shell(
        <>
          <Title lead="Your call" big="Who can reach you?" tag="change it any time" />
          <fieldset className="mt-5">
            <legend className="mb-2 text-sm font-semibold">Who can message you</legend>
            <div className="flex flex-col gap-2">
              {(
                [
                  ["requests", "Anyone, as a message request"],
                  ["following", "Only people I follow"],
                  ["friends", "Only friends"],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className={`flex h-12 items-center gap-3 rounded-[14px] px-4 text-[15px] font-semibold ${dm === value ? "bg-white text-[#1F2937]" : "bg-[#3B1574]"}`}
                >
                  <input
                    type="radio"
                    name="dm"
                    value={value}
                    checked={dm === value}
                    onChange={() => setDm(value)}
                    className="size-5 accent-[#6D28D9]"
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-3.5 flex flex-col gap-3">
            <Toggle label="Find me by name" sub="People can search for you by name or username." on={findable} onChange={setFindable} />
            <Toggle
              label="Show me to my schoolmates"
              sub="Suggest me to people with the same SHS or hall."
              on={suggest}
              onChange={setSuggest}
            />
          </div>
          <ErrorNote message={error} />
        </>,
        <Primary disabled={pending} onClick={() => run(() => savePrivacy(dm, findable, suggest), "campus")}>
          {pending ? "Saving…" : "Continue"}
        </Primary>,
        back("rules"),
      );

    case "campus": {
      if (path === "shs_graduate")
        return shell(
          <>
            <Title lead="Later on" big="Check in on campus" tag="once you start uni" />
            <p className="mt-6 text-base leading-relaxed text-[#E4D8FF]">
              When you start university, you&apos;ll check in on campus to get your school badge and unlock everything.
            </p>
          </>,
          <Primary onClick={() => go("people")}>Continue</Primary>,
          back("privacy"),
        );
      const later = (
        <button
          type="button"
          onClick={() => (campusOnly ? router.replace("/student") : go("people"))}
          className="w-full py-3 text-[15px] font-semibold text-white"
        >
          {campusState === "pending" || campusState === "verified" ? "Continue" : "Not on campus? Do it later"}
        </button>
      );
      const notes: Record<CampusState, string | null> = {
        idle: null,
        locating: "Getting your location…",
        denied: "Location is blocked for Perqly. Allow it in your browser's site settings, then try again.",
        pending: "Sent ✓ An admin will approve your badge, usually within 2 working days. We'll let you know.",
        outside: "You don't seem to be on campus right now. Try again when you're there.",
        verified: "Your school badge is already approved ✓",
        rejected: campusNote ? `Your last check wasn't approved: ${campusNote}` : "Your last check wasn't approved. Try again on campus.",
        error: campusNote,
      };
      return shell(
        <>
          <Title lead="Nearly there" big="Check in on campus" tag="get your badge" />
          <div
            aria-hidden
            className="relative mt-5 h-[170px] -rotate-[1.5deg] overflow-hidden rounded-[22px] border-4 border-white bg-[#ECEFF3]"
          >
            <div className="absolute top-[64px] -left-2 h-2.5 w-[420px] -rotate-[10deg] bg-white" />
            <div className="absolute -top-5 left-[200px] h-[240px] w-2.5 rotate-[12deg] bg-white" />
            <div className="absolute top-[28px] left-[60px] h-[110px] w-[210px] rounded-full border-[3px] border-dashed border-[#6D28D9] bg-[#6D28D9]/15" />
            <svg width="34" height="42" viewBox="0 0 30 38" className="absolute top-[52px] left-[150px]">
              <path d="M15 36S3 22 3 14a12 12 0 0 1 24 0c0 8-12 22-12 22z" fill="#E5521D" stroke="#fff" strokeWidth="2.5" />
              <circle cx="15" cy="14" r="4.5" fill="#fff" />
            </svg>
          </div>
          <ul className="mt-4 flex flex-col gap-2 text-sm leading-snug text-[#E4D8FF]">
            <li>✓ We check your location once, only with your OK.</li>
            <li>✓ We keep &ldquo;inside campus&rdquo; or &ldquo;outside&rdquo;, never where you are.</li>
            <li>✓ A Perqly admin approves your badge.</li>
          </ul>
          {!campus.hasArea && campusState === "idle" && (
            <p className="mt-3 rounded-xl bg-white/10 px-4 py-3 text-sm font-semibold text-[#FFB396]">
              Your school&apos;s campus area isn&apos;t set up yet, so the check may not work. You can do it later.
            </p>
          )}
          {notes[campusState] && (
            <p
              role="status"
              className={`mt-3 rounded-xl px-4 py-3 text-sm font-semibold ${campusState === "pending" || campusState === "verified" ? "bg-lime-400 text-[#1F2937]" : "bg-white/10 text-[#FFB396]"}`}
            >
              {notes[campusState]}
            </p>
          )}
        </>,
        <>
          {campusState !== "pending" && campusState !== "verified" && (
            <Primary disabled={campusState === "locating" || pending} onClick={checkCampus}>
              {campusState === "locating" || pending ? "Checking…" : "Check my location"}
            </Primary>
          )}
          {later}
        </>,
        campusOnly ? null : back("privacy"),
      );
    }

    case "people":
      return shell(
        <>
          <Title lead="Look who's here" big="Your people" tag="same SHS, same campus" />
          {people === null ? (
            <p className="mt-6 text-sm text-[#D6C3FF]">Looking…</p>
          ) : people.length === 0 ? (
            <p className="mt-6 text-base leading-relaxed text-[#E4D8FF]">
              Nobody with your SHS or hall yet. As more people join, they&apos;ll show up here and on your feed.
            </p>
          ) : (
            <ul className="mt-5 flex flex-col gap-2">
              {people.map((p) => (
                <li key={p.user_id} className="flex items-center gap-3 rounded-[18px] bg-[#3B1574] px-3 py-2.5">
                  <span
                    aria-hidden
                    className="flex size-11 shrink-0 items-center justify-center rounded-full border-[3px] border-white bg-[#F6D88A] font-bold text-[#5B3F00]"
                  >
                    {(p.display_name ?? p.username ?? "?").slice(0, 2).toUpperCase()}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-[15px] font-bold">{p.display_name ?? p.username}</span>
                    <span className="flex items-center gap-1.5 text-xs text-[#D6C3FF]">
                      <span className="rounded-full bg-[#1E5AA8] px-2 font-bold text-white">
                        {p.match === "same_shs" ? "Same SHS" : "Same hall"}
                      </span>
                      {p.path === "shs_graduate" ? "Fresher" : (p.level ?? "")}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={!!added[p.user_id]}
                    onClick={() =>
                      startTransition(async () => {
                        const r = await addFriend(p.user_id);
                        if (r.ok) setAdded({ ...added, [p.user_id]: "Requested" });
                        else setError(r.message);
                      })
                    }
                    className="h-10 rounded-full bg-lime-400 px-4 text-sm font-bold text-[#1F2937] disabled:bg-transparent disabled:text-white disabled:ring-2 disabled:ring-[#6D4FA8]"
                  >
                    {added[p.user_id] ?? "Add friend"}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-[13px] text-[#D6C3FF]">Only people who chose &ldquo;Show me to my schoolmates&rdquo; appear here.</p>
          <ErrorNote message={error} />
        </>,
        <Primary onClick={() => go("notifications")}>Continue</Primary>,
        back("campus"),
      );

    case "notifications":
      return shell(
        <>
          <Title lead="One more thing" big="Don't miss a thing" tag="you choose what" />
          <p className="mt-6 text-base leading-relaxed text-[#E4D8FF]">
            Get a ping when someone adds you, your school badge is approved, or an event you&apos;re going to is tomorrow. Turn each kind on
            or off in settings.
          </p>
          <div className="mt-5 rounded-2xl bg-white p-4 text-[#1F2937]">
            <PushToggle vapidPublicKey={vapidPublicKey} compact />
          </div>
        </>,
        <>
          <Primary onClick={() => go("install")}>Continue</Primary>
          <button type="button" onClick={() => go("install")} className="w-full py-3 text-[15px] font-semibold text-white">
            Skip
          </button>
        </>,
        back("people"),
      );

    case "install":
      return shell(
        <>
          <Title lead="Keep it close" big="Add Perqly to your home screen" tag="one tap" small />
          <ul className="mt-6 flex flex-col gap-2.5 text-sm leading-snug text-[#E4D8FF]">
            <li>✓ Full screen, no browser bars</li>
            <li>✓ Small download, light on data</li>
            <li>✓ Opens straight to your feed</li>
          </ul>
          <div className="mt-6">
            <InstallButton />
          </div>
        </>,
        <>
          <Primary onClick={() => go("done")}>Continue</Primary>
          <button type="button" onClick={() => go("done")} className="w-full py-3 text-[15px] font-semibold text-white">
            Skip
          </button>
        </>,
        back("notifications"),
      );

    case "done":
      return shell(
        <>
          <Title lead={`${displayName.split(" ")[0] || "You"}, you're`} big="in!" tag="welcome to Perqly" />
          <div aria-hidden className="relative mx-auto mt-6 h-[260px] w-[330px]">
            <div className="absolute top-2.5 left-5 h-[240px] w-[260px] rounded-[46%_54%_40%_60%/50%_42%_58%_50%] bg-orange-500" />
            <div className="absolute top-0 left-9 h-[230px] w-[240px] rounded-[58%_42%_55%_45%/45%_55%_45%_55%] bg-lime-400" />
            <div
              className={`${serif} absolute top-11 left-[95px] flex size-[130px] items-center justify-center rounded-full border-[5px] border-white bg-[#F6D88A] text-5xl font-black text-[#5B3F00]`}
            >
              {(displayName || "P").slice(0, 2).toUpperCase()}
            </div>
            <div className="absolute top-8 left-0">
              <Sticker
                bg={path === "shs_graduate" ? "#FFD23F" : "#FF6B35"}
                fg={path === "shs_graduate" ? "#2A0F55" : "#FFFFFF"}
                rotate={-10}
              >
                {path === "shs_graduate" ? "Fresher" : (level ?? "Hi!")}
              </Sticker>
            </div>
            {shs.trim() && (
              <div className="absolute top-5 right-0">
                <Sticker bg="#1E5AA8" fg="#FFFFFF" rotate={8}>
                  {shs.trim().slice(0, 12)}
                </Sticker>
              </div>
            )}
          </div>
          <ErrorNote message={error} />
        </>,
        <Primary
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const r = await completeOnboarding();
              if (r.ok) router.replace("/student");
              else setError(r.ok ? null : r.message);
            })
          }
        >
          {pending ? "One moment…" : "Go to my feed"}
        </Primary>,
        back("install"),
      );
  }
}
