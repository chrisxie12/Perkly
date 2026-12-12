"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/**
 * Photos for the welcome collages. Put real photos (that you have the rights to) in
 * public/welcome/ and set their paths here. Until then each frame shows a soft placeholder.
 */
const PHOTOS: Record<string, string | null> = {
  friends: null,
  selfie: null,
  party: null,
  study: null,
  duo: null,
  friend: null,
  group: null,
};

const SLIDE_MS = 3500;

function Photo({ id, w, h, tint, radius = 0 }: { id: string; w: number; h: number; tint: string; radius?: number }) {
  const src = PHOTOS[id];
  const box: CSSProperties = { width: w, height: h, borderRadius: radius, background: tint };
  if (src) {
    return <Image src={src} alt="" width={w * 2} height={h * 2} style={{ ...box, objectFit: "cover" }} />;
  }
  return (
    <div style={box} className="flex items-center justify-center">
      <svg width={Math.min(w, h) * 0.38} viewBox="0 0 24 24" fill="none" stroke="rgb(42 15 85 / .35)" strokeWidth="1.6" aria-hidden>
        <circle cx="9" cy="8" r="3.5" />
        <circle cx="17" cy="9" r="2.5" />
        <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 14c3 0 5.5 2 5.5 5" strokeLinecap="round" />
      </svg>
    </div>
  );
}

const abs = (style: CSSProperties): CSSProperties => ({ position: "absolute", ...style });
const shadow = "0 10px 24px rgb(0 0 0 / .3)";
const hand = "var(--font-caveat), cursive";

function Polaroid({ x, y, r, children }: { x: number; y: number; r: number; children: ReactNode }) {
  return (
    <div style={abs({ left: x, top: y, padding: "8px 8px 10px", background: "#fff", transform: `rotate(${r}deg)`, boxShadow: shadow })}>
      {children}
    </div>
  );
}

function Blob({ x, y, w, h, color, shape }: { x: number; y: number; w: number; h: number; color: string; shape: string }) {
  return <div aria-hidden style={abs({ left: x, top: y, width: w, height: h, borderRadius: shape, background: color })} />;
}

function Smiley({ x, y }: { x: number; y: number }) {
  return (
    <svg width="54" height="54" viewBox="0 0 54 54" aria-hidden style={abs({ left: x, top: y, transform: "rotate(-10deg)" })}>
      <circle cx="27" cy="27" r="25" fill="#FFD23F" stroke="#fff" strokeWidth="3" />
      <circle cx="19" cy="22" r="3" fill="#1F2937" />
      <circle cx="35" cy="22" r="3" fill="#1F2937" />
      <path d="M16 32c4 7 18 7 22 0" stroke="#1F2937" strokeWidth="3" fill="none" strokeLinecap="round" />
    </svg>
  );
}

function Pin({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <svg width="30" height="38" viewBox="0 0 30 38" aria-hidden style={abs({ left: x, top: y })}>
      <path d="M15 36S3 22 3 14a12 12 0 0 1 24 0c0 8-12 22-12 22z" fill={color} stroke="#fff" strokeWidth="2.5" />
      <circle cx="15" cy="14" r="4.5" fill="#fff" />
    </svg>
  );
}

function Road({ x, y, w, r }: { x: number; y: number; w: number; r: number }) {
  return (
    <div
      style={abs({
        left: x,
        top: y,
        width: w,
        height: 9,
        background: "#fff",
        transform: `rotate(${r}deg)`,
        transformOrigin: "left center",
      })}
    />
  );
}

function PostCard({ x, y, w, h, r, photo, tint }: { x: number; y: number; w: number; h: number; r: number; photo: string; tint: string }) {
  return (
    <div
      style={abs({
        left: x,
        top: y,
        width: w,
        padding: "8px 8px 12px",
        background: "#fff",
        borderRadius: 18,
        transform: `rotate(${r}deg)`,
        boxShadow: shadow,
      })}
    >
      <Photo id={photo} w={w - 16} h={h} tint={tint} radius={12} />
      <div className="mt-2 flex gap-2.5 pl-1" aria-hidden>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="#E5521D">
          <path d="M12 21S3 15 3 8.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 9 2.5C21 15 12 21 12 21z" />
        </svg>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1F2937" strokeWidth="2">
          <path d="M4 5h16v11H9l-5 4z" />
        </svg>
      </div>
    </div>
  );
}

const TORN =
  "polygon(0 4%,6% 0,14% 3%,22% 0,31% 2%,40% 0,52% 3%,61% 0,72% 2%,83% 0,92% 3%,100% 1%,98% 12%,100% 25%,97% 38%,100% 52%,98% 66%,100% 80%,97% 92%,100% 100%,88% 97%,76% 100%,64% 97%,50% 100%,38% 97%,25% 100%,12% 97%,0 100%,2% 86%,0 72%,3% 58%,0 44%,2% 30%,0 16%)";

export function CollageFriends() {
  return (
    <>
      <Blob x={6} y={40} w={330} h={340} color="#FF6B35" shape="46% 54% 40% 60% / 50% 42% 58% 50%" />
      <Blob x={20} y={30} w={310} h={330} color="#D4FF00" shape="58% 42% 55% 45% / 45% 55% 45% 55%" />
      <div
        aria-hidden
        style={abs({ left: 22, top: 20, width: 300, height: 350, background: "#E9DCC4", transform: "rotate(-2deg)", clipPath: TORN })}
      />
      <Polaroid x={30} y={34} r={-5}>
        <Photo id="friends" w={180} h={170} tint="#D6C3FF" />
      </Polaroid>
      <div
        style={abs({
          left: 196,
          top: 26,
          width: 128,
          padding: "12px 12px 14px",
          background: "#F4F7A8",
          transform: "rotate(4deg)",
          boxShadow: "0 6px 14px rgb(0 0 0 / .2)",
          fontFamily: hand,
          fontSize: 22,
          lineHeight: 1.05,
          color: "#1F2937",
        })}
      >
        Lecture&apos;s done.
        <br />
        Waakye?
      </div>
      <Polaroid x={170} y={190} r={6}>
        <Photo id="selfie" w={150} h={150} tint="#FFC5AD" />
      </Polaroid>
      <div
        style={abs({
          left: 204,
          top: 132,
          padding: "6px 12px",
          background: "#fff",
          transform: "rotate(-3deg)",
          fontFamily: hand,
          fontSize: 24,
          color: "#1F2937",
          borderBottom: "3px solid #E5521D",
        })}
      >
        Hall week mood
      </div>
      <div
        style={abs({
          left: 40,
          top: 250,
          width: 140,
          height: 96,
          background: "#FBF7EE",
          transform: "rotate(-4deg)",
          padding: "12px 14px",
          boxSizing: "border-box",
          fontFamily: hand,
          fontSize: 28,
          lineHeight: 1,
          color: "#1F2937",
          boxShadow: "0 4px 10px rgb(0 0 0 / .15)",
        })}
      >
        Best day
        <br />
        ever
      </div>
      <Smiley x={150} y={178} />
      <svg width="40" height="38" viewBox="0 0 40 38" aria-hidden style={abs({ left: 10, top: 14, transform: "rotate(-14deg)" })}>
        <path d="M20 35S3 24 3 12a9 9 0 0 1 17-4 9 9 0 0 1 17 4c0 12-17 23-17 23z" fill="#FF6B35" stroke="#fff" strokeWidth="3" />
      </svg>
    </>
  );
}

export function CollageEvents() {
  return (
    <>
      <Blob x={4} y={30} w={340} h={350} color="#FF6B35" shape="52% 48% 44% 56% / 48% 56% 44% 52%" />
      <Blob x={18} y={18} w={316} h={350} color="#D4FF00" shape="44% 56% 52% 48% / 55% 45% 55% 45%" />
      <div
        aria-hidden
        style={abs({
          left: 40,
          top: 24,
          width: 260,
          height: 330,
          borderRadius: 24,
          background: "#ECEFF3",
          overflow: "hidden",
          transform: "rotate(3deg)",
          boxShadow: "0 12px 28px rgb(0 0 0 / .3)",
        })}
      >
        <div style={abs({ left: 30, top: 150, width: 90, height: 70, borderRadius: 14, background: "#CDEBC8" })} />
        <div style={abs({ left: 160, top: 40, width: 70, height: 60, borderRadius: 12, background: "#CDEBC8" })} />
        <Road x={-10} y={110} w={300} r={-12} />
        <Road x={-10} y={240} w={300} r={8} />
        <Road x={90} y={-10} w={360} r={78} />
        <Road x={190} y={0} w={360} r={96} />
        <Pin x={120} y={70} color="#6D28D9" />
        <Pin x={60} y={190} color="#E5521D" />
        <Pin x={190} y={150} color="#6D28D9" />
        <Pin x={150} y={250} color="#0F0A1A" />
      </div>
      <div
        style={abs({
          left: 0,
          top: 40,
          width: 176,
          padding: 8,
          background: "#fff",
          borderRadius: 16,
          transform: "rotate(-5deg)",
          boxShadow: shadow,
          display: "flex",
          gap: 8,
          color: "#1F2937",
        })}
      >
        <Photo id="party" w={56} h={56} tint="#FFC5AD" radius={10} />
        <div className="flex flex-col gap-0.5 text-[11px] text-[#4B5563]">
          <strong className="text-[13px] text-[#1F2937]">Hall Week jam</strong>
          Main field
          <span className="font-bold text-[#B83F14]">Tonight · 7pm</span>
        </div>
      </div>
      <div
        style={abs({
          left: 196,
          top: 220,
          width: 150,
          padding: 8,
          background: "#fff",
          borderRadius: 16,
          transform: "rotate(5deg)",
          boxShadow: shadow,
          display: "flex",
          flexDirection: "column",
          gap: 6,
          color: "#1F2937",
        })}
      >
        <Photo id="study" w={134} h={74} tint="#D6C3FF" radius={10} />
        <strong className="text-[13px]">Exam study group</strong>
        <span className="text-[11px] text-[#4B5563]">Library · 24 going</span>
      </div>
      <div
        style={abs({
          left: 30,
          top: 312,
          padding: "6px 12px",
          background: "#FFD23F",
          borderRadius: 99,
          transform: "rotate(-6deg)",
          fontFamily: hand,
          fontSize: 22,
          color: "#1F2937",
          boxShadow: "0 4px 10px rgb(0 0 0 / .2)",
        })}
      >
        Trending
      </div>
    </>
  );
}

export function CollagePeople() {
  return (
    <>
      <Blob x={10} y={36} w={330} h={340} color="#D4FF00" shape="48% 52% 56% 44% / 52% 44% 56% 48%" />
      <Blob x={150} y={200} w={200} h={190} color="#FF6B35" shape="50%" />
      <PostCard x={70} y={18} w={220} h={250} r={-3} photo="duo" tint="#D6C3FF" />
      <PostCard x={4} y={70} w={104} h={100} r={-9} photo="friend" tint="#FFC5AD" />
      <PostCard x={236} y={230} w={112} h={110} r={7} photo="group" tint="#E3E8EF" />
      <div
        style={abs({
          left: 10,
          top: 250,
          width: 120,
          padding: "10px 12px",
          background: "#F4F7A8",
          transform: "rotate(-6deg)",
          fontFamily: hand,
          fontSize: 22,
          lineHeight: 1.05,
          color: "#1F2937",
          boxShadow: "0 6px 14px rgb(0 0 0 / .2)",
        })}
      >
        Met them before day one!
      </div>
    </>
  );
}

const SLIDES = [
  { collage: <CollageFriends />, lead: "Your next", big: "Friendship", tag: "starts here" },
  { collage: <CollageEvents />, lead: "Something's", big: "Popping", tag: "on campus" },
  { collage: <CollagePeople />, lead: "Find your", big: "People", tag: "before day one" },
];

export const OUTLINE =
  "4px 0 #fff,-4px 0 #fff,0 4px #fff,0 -4px #fff,3px 3px #fff,-3px 3px #fff,3px -3px #fff,-3px -3px #fff,0 8px 0 rgb(0 0 0 / .25)";

export function WelcomeCarousel() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [still, setStill] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setStill(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  const restart = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(() => setIndex((i) => (i + 1) % SLIDES.length), SLIDE_MS);
  }, []);

  useEffect(() => {
    if (paused || still) {
      if (timer.current) clearInterval(timer.current);
      return;
    }
    restart();
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [paused, still, restart]);

  const ease = still ? "none" : "transform .7s cubic-bezier(.22,1,.36,1), opacity .7s ease";

  return (
    <section
      aria-roledescription="carousel"
      aria-label="What you can do on Perqly"
      className="flex flex-col items-center"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="w-[390px] max-w-full overflow-hidden">
        <div className="flex w-[1170px]" style={{ transform: `translateX(-${index * 390}px)`, transition: ease }}>
          {SLIDES.map((slide, n) => (
            <div
              key={slide.big}
              role="group"
              aria-roledescription="slide"
              aria-label={`${n + 1} of ${SLIDES.length}`}
              aria-hidden={n !== index}
              className="flex w-[390px] shrink-0 flex-col items-center px-5"
              style={{ opacity: n === index ? 1 : 0.25, transform: n === index ? "none" : "scale(.88)", transition: ease }}
            >
              <div className="relative h-[400px] w-[350px] shrink-0 origin-top max-[370px]:scale-90">{slide.collage}</div>
              <div className="mt-6 flex flex-col items-center text-center">
                <p className="font-[family-name:var(--font-fraunces)] text-[26px] font-bold text-white">{slide.lead}</p>
                <p
                  className="mt-0.5 font-[family-name:var(--font-fraunces)] text-[62px] leading-none font-black tracking-[-2px] text-[#1F2937]"
                  style={{ textShadow: OUTLINE }}
                >
                  {slide.big}
                </p>
                <p
                  className="mt-2 -rotate-3 rounded-[14px] bg-lime-400 px-[18px] pt-0.5 pb-1.5 text-[40px] leading-[1.1] font-bold text-[#1F2937]"
                  style={{ fontFamily: hand }}
                >
                  {slide.tag}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1 flex gap-1">
        {SLIDES.map((slide, n) => (
          <button
            key={slide.big}
            type="button"
            aria-label={`Show slide ${n + 1}`}
            aria-current={n === index}
            onClick={() => {
              setIndex(n);
              if (!paused && !still) restart();
            }}
            className="flex h-8 w-11 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-lime-400 focus-visible:outline-none"
          >
            <span className={`block h-2 rounded-full transition-all ${n === index ? "w-[22px] bg-lime-400" : "w-2 bg-[#6D4FA8]"}`} />
          </button>
        ))}
      </div>
    </section>
  );
}
