import type { Metadata } from "next";
import { ProfileRoute } from "@/components/community/profile-route";

export async function generateMetadata({ params }: { params: Promise<{ username: string }> }): Promise<Metadata> {
  const { username } = await params;
  return { title: `@${decodeURIComponent(username)}` };
}

export default async function UserProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  return <ProfileRoute username={decodeURIComponent(username)} />;
}
