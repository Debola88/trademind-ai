import type { Metadata } from "next";
import { Suspense } from "react";
import { TeamJoin } from "@/components/settings/team-join";

export const metadata: Metadata = { title: "Join a team · CorraTrade" };

export default function TeamJoinPage() {
  // The page reads the invite token from the address, which needs a Suspense boundary to be built ahead of time.
  return (
    <Suspense fallback={null}>
      <TeamJoin />
    </Suspense>
  );
}
