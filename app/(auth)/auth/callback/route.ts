import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/actions/supabase/server";

function safeNextPath(requestUrl: URL) {
  const next = requestUrl.searchParams.get("next");
  if (!next?.startsWith("/")) return "/";
  try {
    const target = new URL(next, requestUrl);
    return target.origin === requestUrl.origin ? next : "/";
  } catch {
    return "/";
  }
}

function redirectAfterRecovery(url: URL) {
  const response = NextResponse.redirect(url);
  response.cookies.delete("password-recovery-requested");
  return response;
}

function redirectAfterEmailChange(url: URL, completed: boolean) {
  const response = NextResponse.redirect(url);

  if (completed) {
    response.cookies.delete("email-change-requested");
  }

  return response;
}

async function continueEmailChange(requestUrl: URL, requestedEmail: string) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return null;
  }

  const completed = user.email?.trim().toLowerCase() === requestedEmail;

  if (completed) {
    const { error: refreshError } = await supabase.auth.refreshSession();

    if (refreshError) {
      console.error(
        "Unable to refresh session after email change:",
        refreshError,
      );
    }
  }

  return redirectAfterEmailChange(new URL("/profile", requestUrl), completed);
}

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const tokenHash = requestUrl.searchParams.get("token_hash");
  const type = requestUrl.searchParams.get("type");
  const requestedEmail =
    request.cookies.get("email-change-requested")?.value.trim().toLowerCase() ??
    null;
  const isEmailChange = Boolean(requestedEmail);

  // Invite links from People: confirm the invite, then set a password.
  if (tokenHash && type === "invite") {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: "invite",
    });

    const target = new URL(
      error ? "/login?error=invalid-invite-link" : "/update-password",
      requestUrl,
    );
    return NextResponse.redirect(target);
  }

  if (tokenHash && type === "recovery") {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: "recovery",
    });

    if (!error) {
      return redirectAfterRecovery(new URL("/update-password", requestUrl));
    }

    const loginUrl = new URL("/login", requestUrl);
    loginUrl.searchParams.set("error", "invalid-reset-link");
    return redirectAfterRecovery(loginUrl);
  }

  if (code) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    const isPasswordRecovery =
      request.cookies.get("password-recovery-requested")?.value === "true";

    if (!error) {
      const nextPath = isPasswordRecovery
        ? "/update-password"
        : isEmailChange
          ? "/profile"
          : safeNextPath(requestUrl);
      const redirectUrl = new URL(nextPath, requestUrl);

      if (isPasswordRecovery) {
        return redirectAfterRecovery(redirectUrl);
      }

      if (isEmailChange) {
        return redirectAfterEmailChange(
          redirectUrl,
          data.user.email?.trim().toLowerCase() === requestedEmail,
        );
      }

      return NextResponse.redirect(redirectUrl);
    }

    if (isPasswordRecovery) {
      const loginUrl = new URL("/login", requestUrl);
      loginUrl.searchParams.set("error", "invalid-reset-link");
      return redirectAfterRecovery(loginUrl);
    }
  }

  // An invite link that couldn't be verified (expired, or an email sent
  // before the invite template used token_hash).
  if (requestUrl.searchParams.get("flow") === "invite") {
    return NextResponse.redirect(
      new URL("/login?error=invalid-invite-link", requestUrl),
    );
  }

  if (requestUrl.searchParams.get("flow") === "recovery") {
    const loginUrl = new URL("/login", requestUrl);
    loginUrl.searchParams.set("error", "invalid-reset-link");
    return redirectAfterRecovery(loginUrl);
  }

  if (requestedEmail) {
    const response = await continueEmailChange(requestUrl, requestedEmail);

    if (response) {
      return response;
    }
  }

  const loginUrl = new URL("/login", requestUrl);
  loginUrl.searchParams.set("error", "invalid-auth-link");
  return NextResponse.redirect(loginUrl);
}
