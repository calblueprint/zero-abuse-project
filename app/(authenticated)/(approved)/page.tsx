import HomeView from "@/components/home/HomeView";
import { getLatestPatterns } from "@/db/queries/patterns";
import { getRecentlyAccessedItems } from "@/db/queries/recently-accessed";
import { requireApprovedUser } from "@/lib/auth/access";

export const metadata = { title: "Home" };

export default async function Home() {
  const user = await requireApprovedUser();
  const [{ patterns, total }, recentlyAccessedItems] = await Promise.all([
    getLatestPatterns(3),
    getRecentlyAccessedItems(),
  ]);

  return (
    <HomeView
      firstName={user.firstName}
      lastName={user.lastName}
      email={user.email}
      isAdmin={user.isAdmin}
      today={new Date().toISOString()}
      patterns={patterns}
      totalPatterns={total}
      recentlyAccessedItems={recentlyAccessedItems}
    />
  );
}
