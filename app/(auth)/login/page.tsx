import { redirect } from "next/navigation";
import { StatusBlock } from "@/components/auth/ui";
import { getVerifiedAuthUser } from "@/lib/auth/user";
import VerificationExpired from "../verification-needed/expired-form";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

type LoginPageProps = {
  searchParams: Promise<{ error?: string; message?: string }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  if (await getVerifiedAuthUser()) {
    redirect("/");
  }

  const { error, message } = await searchParams;

  if (message === "password-updated") {
    return (
      <StatusBlock
        eyebrow="Account recovery"
        title="Password updated"
        description="Sign in with your new password."
        primaryHref="/login"
        primaryLabel="Back to sign in"
      />
    );
  }

  if (error === "invalid-reset-link") {
    return (
      <StatusBlock
        title="Reset link expired"
        description="Request a new reset link."
        primaryHref="/reset-password"
        primaryLabel="Send a new link"
        secondaryHref="/login"
        secondaryLabel="Back to log in"
      />
    );
  }

  if (error === "invalid-invite-link") {
    return (
      <StatusBlock
        title="Invite link expired"
        description="This invite was used, cancelled or has expired. Ask an admin to send a new one."
        primaryHref="/login"
        primaryLabel="Back to log in"
      />
    );
  }

  if (error === "invalid-auth-link") {
    return <VerificationExpired />;
  }

  return <LoginForm error={error} />;
}
