"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ProfileView } from "./profile-dialog";

/** A trader's profile as its own page, so it can be linked to. */
export function ProfileRoute({ username }: { username: string }) {
  const router = useRouter();
  return (
    <section className="panel">
      <Link href="/community" className="mb-5 inline-flex items-center gap-1.5 text-[12px] text-zinc-400 hover:text-zinc-100">
        <ArrowLeft size={13} /> Community
      </Link>
      <ProfileView username={username} variant="page" onOpenChannel={(channelId) => router.push(`/community?channel=${channelId}`)} />
    </section>
  );
}
