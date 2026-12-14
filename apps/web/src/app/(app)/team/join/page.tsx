import type { Metadata } from "next";
import { TeamJoin } from "@/components/settings/team-join";

export const metadata: Metadata = { title: "Join a team · CorraTrade" };

export default function TeamJoinPage() {
  return <TeamJoin />;
}
