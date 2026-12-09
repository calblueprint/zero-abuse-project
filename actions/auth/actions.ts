"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isPendingInvite } from "@/actions/supabase/profile";
import { createSupabaseServerClient } from "@/actions/supabase/server";
import { siteUrl } from "@/lib/auth/site-url";
import { validateEmail } from "@/lib/validation/email";
import { passwordIsValid } from "@/lib/validation/password";

function formValue(formData: FormData, name: string) {
  return String(formData.get(name) ?? "");
}

function redirectWithCode(
  path: string,
  key: "error" | "message",
  code: string,
) {
  const searchParams = new URLSearchParams({ [key]: code });
  redirect(`${path}?${searchParams}`);
}

export async function signIn(formData: FormData) {
  const email = formValue(formData, "email").trim().toLowerCase();
  const password = formValue(formData, "password");

  if (validateEmail(email)) {
    redirectWithCode("/login", "error", "invalid-email");
  }

  if (!password) {
    redirectWithCode("/login", "error", "missing-password");
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    if (error.code === "email_not_confirmed") {
      redirectWithCode("/login", "error", "email-not-confirmed");
    }

    redirectWithCode(
      "/login",
      "error",
      error.code === "invalid_credentials"
        ? "invalid-credentials"
        : "signin-failed",
    );
  }

  if (!data.session) {
    redirectWithCode("/login", "error", "signin-failed");
  }

  redirect("/");
}

export async function signUp(formData: FormData) {
  const email = formValue(formData, "email").trim().toLowerCase();
  const password = formValue(formData, "password");
  const confirmPassword = formValue(formData, "confirmPassword");

  if (validateEmail(email)) {
    redirectWithCode("/sign-up", "error", "invalid-email");
  }

  if (!passwordIsValid(password)) {
    redirectWithCode("/sign-up", "error", "invalid-password");
  }

  if (password !== confirmPassword) {
    redirectWithCode("/sign-up", "error", "password-mismatch");
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${await siteUrl()}/auth/callback?next=/onboarding`,
    },
  });

  if (
    error?.code === "email_exists" ||
    error?.code === "user_already_exists" ||
    data.user?.identities?.length === 0
  ) {
    redirectWithCode("/sign-up", "error", "email-already-registered");
  }

  if (error) {
    redirectWithCode("/sign-up", "error", "signup-failed");
  }

  if (data.session) {
    redirect("/");
  }

  const searchParams = new URLSearchParams({ email });
  redirect(`/verification-needed?${searchParams}`);
}

export async function resendVerification(formData: FormData) {
  const email = formValue(formData, "email").trim().toLowerCase();

  if (validateEmail(email)) {
    redirect("/sign-up");
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email,
    options: {
      emailRedirectTo: `${await siteUrl()}/auth/callback?next=/onboarding`,
    },
  });
  const searchParams = new URLSearchParams({
    email,
    ...(error ? { error: "resend-failed" } : { message: "resent" }),
  });

  redirect(`/verification-needed?${searchParams}`);
}

export async function requestPasswordReset(formData: FormData) {
  const email = formValue(formData, "email").trim().toLowerCase();
  const isResend = formValue(formData, "intent") === "resend";

  if (validateEmail(email)) {
    redirectWithCode("/reset-password", "error", "invalid-email");
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${await siteUrl()}/auth/callback?flow=recovery`,
  });

  if (error) {
    redirectWithCode("/reset-password", "error", "reset-failed");
  }

  (await cookies()).set("password-recovery-requested", "true", {
    httpOnly: true,
    maxAge: 60 * 60,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });

  redirectWithCode(
    "/reset-password",
    "message",
    isResend ? "resent" : "email-sent",
  );
}

export async function updatePassword(formData: FormData) {
  const password = formValue(formData, "password");
  const confirmPassword = formValue(formData, "confirmPassword");

  if (!passwordIsValid(password)) {
    redirectWithCode("/update-password", "error", "invalid-password");
  }

  if (password !== confirmPassword) {
    redirectWithCode("/update-password", "error", "password-mismatch");
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirectWithCode("/login", "error", "expired-session");
  }

  const { error } = await supabase.auth.updateUser({ password });

  if (error) {
    redirectWithCode("/update-password", "error", "update-failed");
  }

  // Someone accepting an invite carries on to onboarding, still signed in.
  if (user && (await isPendingInvite(user.id))) {
    redirect("/onboarding");
  }

  await supabase.auth.signOut({ scope: "global" });
  redirectWithCode("/login", "message", "password-updated");
}

export async function signOut() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}
