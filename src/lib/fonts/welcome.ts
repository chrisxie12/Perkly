import localFont from "next/font/local";

// Welcome-screen type (SIL Open Font Licence, see app/fonts/*-LICENSE.txt).
export const fraunces = localFont({
  src: [
    { path: "../../app/fonts/fraunces-latin-700-normal.woff2", weight: "700" },
    { path: "../../app/fonts/fraunces-latin-900-normal.woff2", weight: "900" },
  ],
  variable: "--font-fraunces",
  display: "swap",
});

export const caveat = localFont({
  src: "../../app/fonts/caveat-latin-700-normal.woff2",
  weight: "700",
  variable: "--font-caveat",
  display: "swap",
});
