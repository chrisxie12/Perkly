import { describe, expect, it } from "vitest";
import { showsTabs, showsTopBar } from "@/components/layout/frame-chrome";

describe("student screens and tabs", () => {
  it("students have no shared top bar: each screen draws its own purple header", () => {
    for (const p of ["/student", "/student/messages", "/student/me", "/student/messages/0b7e"]) {
      expect(showsTopBar("student", p)).toBe(false);
    }
  });
  it("shows the tabs on the main screens", () => {
    for (const p of ["/student", "/student/campus", "/student/messages", "/student/me", "/student/friends", "/student/notifications"]) {
      expect(showsTabs("student", p)).toBe(true);
    }
  });
  it("hides the tabs on screens opened from them", () => {
    for (const p of ["/student/messages/0b7e", "/student/friends/chat/0b7e", "/student/posts/0b7e", "/student/campus/tickets/0b7e"]) {
      expect(showsTabs("student", p)).toBe(false);
    }
  });
  it("leaves other areas alone", () => {
    expect(showsTopBar("merchant", "/merchant/messages/0b7e")).toBe(true);
    expect(showsTabs("merchant", "/merchant/messages/0b7e")).toBe(true);
  });
});
