import { signOut } from "@/actions/auth/actions";
import { isPendingInvite } from "@/actions/supabase/profile";
import { CenterButton } from "@/components/auth/ui";
import { requireVerifiedAuthUser } from "@/lib/auth/user";
import { UpdatePasswordForm } from "./update-password-form";

export const metadata = { title: "Update your password" };

type UpdatePasswordPageProps = {
  searchParams: Promise<{ error?: string }>;
};

export default async function UpdatePasswordPage({
  searchParams,
}: UpdatePasswordPageProps) {
  const user = await requireVerifiedAuthUser();
  const { error } = await searchParams;

  return (
    <>
      <UpdatePasswordForm
        error={error}
        invited={await isPendingInvite(user.id)}
      />
      <form action={signOut}>
        <CenterButton type="submit">Back to log in</CenterButton>
      </form>
    </>
  );
}
