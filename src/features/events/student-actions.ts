"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/features/auth/types";
import { readAnswers, studentEventMessage } from "./student";

// Students registering, cancelling and booking sessions. Each action calls one database
// function, which checks verification, the audience, the event's state, capacity and limits,
// and sends the student's own in-app message. Nothing here touches payments: paid events are
// paid at the door.

const uuid = z.uuid();
const unavailable: FormState = { status: "error", message: "This isn't available in this environment yet." };
const reload: FormState = { status: "error", message: "Reload the page and try again." };

function refresh(postId: string) {
  revalidatePath(`/student/campus/events/${postId}`);
  revalidatePath(`/student/campus/posts/${postId}`);
  revalidatePath(`/student/campus/tickets/${postId}`);
  revalidatePath("/student/campus/events");
  revalidatePath("/student/campus/my-events");
  revalidatePath("/student/campus");
}

const STATUS_MESSAGE: Record<string, string> = {
  confirmed: "You're registered. Your ticket is ready.",
  pending: "Registration sent. The organisers will approve or decline it.",
  waitlisted: "You're on the waitlist. We'll tell you if a place opens up.",
};

export async function registerForEvent(_prev: FormState, formData: FormData): Promise<FormState> {
  const postId = uuid.safeParse(formData.get("postId"));
  const answers = readAnswers(formData);
  if (!postId.success || answers === null) return reload;
  if (!hasSupabaseEnv()) return unavailable;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("register_for_event", { p_post_id: postId.data, p_answers: answers });
  if (error) return { status: "error", message: studentEventMessage(error.message) };
  refresh(postId.data);
  const status = (data as { my_registration?: { status?: string } } | null)?.my_registration?.status ?? "";
  return { status: "success", message: STATUS_MESSAGE[status] ?? "Done." };
}

export async function cancelRegistration(_prev: FormState, formData: FormData): Promise<FormState> {
  const postId = uuid.safeParse(formData.get("postId"));
  if (!postId.success) return reload;
  if (!hasSupabaseEnv()) return unavailable;
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_event_registration", { p_post_id: postId.data });
  if (error) return { status: "error", message: studentEventMessage(error.message) };
  refresh(postId.data);
  return { status: "success", message: "Your place is cancelled." };
}

export async function bookSession(_prev: FormState, formData: FormData): Promise<FormState> {
  const postId = uuid.safeParse(formData.get("postId"));
  const sessionId = uuid.safeParse(formData.get("sessionId"));
  const book = formData.get("book") === "yes";
  if (!postId.success || !sessionId.success) return reload;
  if (!hasSupabaseEnv()) return unavailable;
  const supabase = await createClient();
  const { error } = await supabase.rpc(book ? "register_for_session" : "cancel_session_registration", {
    p_session_id: sessionId.data,
  });
  if (error) return { status: "error", message: studentEventMessage(error.message) };
  refresh(postId.data);
  return { status: "success", message: book ? "Session booked." : "Session cancelled." };
}
