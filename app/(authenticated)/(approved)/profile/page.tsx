import { Onest } from "next/font/google";
import { redirect } from "next/navigation";
import { getUserProfile } from "@/actions/supabase/profile";
import AppShell from "@/components/AppShell";
import { getInitialUserAccess, requireApprovedUser } from "@/lib/auth/access";
import { getAuthEmailState } from "@/lib/auth/user";
import { toIsoTimestamp } from "@/lib/utils";
import ProfileView from "./ProfileView";

const onest = Onest({ subsets: ["latin"], variable: "--font-profile" });

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  const user = await requireApprovedUser();
  const [profile, liveEmailState] = await Promise.all([
    getUserProfile(user.userId),
    getAuthEmailState(),
  ]);

  if (!profile) {
    redirect("/onboarding");
  }

  const email = liveEmailState?.email ?? user.email.trim().toLowerCase();

  // Zero Abuse Project emails are approved on sign-up, with no approver.
  const autoApproved =
    !profile.approvalDecidedBy &&
    getInitialUserAccess(email).approvalStatus === "approved";

  return (
    <AppShell
      firstName={profile.firstName}
      lastName={profile.lastName}
      email={email}
      isAdmin={profile.isAdmin}
    >
      <div className={onest.variable} style={{ display: "contents" }}>
        <ProfileView
          profile={{
            firstName: profile.firstName,
            lastName: profile.lastName,
            email,
            pendingEmail: liveEmailState?.pendingEmail ?? null,
            phone: profile.phone ?? "",
            organization: profile.organization ?? "",
            role: profile.role ?? "",
          }}
          isAdmin={profile.isAdmin}
          approvedAt={toIsoTimestamp(profile.approvalDecidedAt)}
          approvedBy={
            profile.approverName ??
            (autoApproved ? "Automatically (Zero Abuse Project email)" : null)
          }
        />
      </div>
    </AppShell>
  );
}
