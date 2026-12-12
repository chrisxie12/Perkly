import { shareImage, shareImageSize } from "@/lib/og/share-image";

export const alt = "Perqly: the social app for students in Ghana, coming in 2027.";
export const size = shareImageSize;
export const contentType = "image/png";

export default function OpengraphImage() {
  return shareImage({
    headline: ["Your campus,", "in your pocket."],
    sub: "Posts, chats and campus events with people from your school. For university students and SHS graduates in Ghana.",
    tag: "Coming in 2027 · starting at GCTU",
    card: { label: "Who it's for", big: "18+", small: "students and SHS graduates" },
  });
}
