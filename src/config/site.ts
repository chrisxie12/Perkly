export const siteConfig = {
  name: "Perqly",
  tagline: "Your campus, in your pocket.",
  description:
    "Perqly is becoming the social app for students in Ghana: posts, chats and campus events with people from your school. Coming in 2027, starting at GCTU.",
  pilotInstitution: "GCTU",
  pilotInstitutionLong: "Ghana Communication Technology University",
  // White, like the app's top bar, so the phone's status and navigation bars blend in.
  themeColor: "#FFFFFF",
  backgroundColor: "#FFFFFF",
} as const;

export const marketingNav = [
  { href: "/#features", label: "What's coming" },
  { href: "/#who", label: "Who it's for" },
  { href: "/#verify", label: "How joining works" },
  { href: "/#faq", label: "FAQ" },
] as const;
