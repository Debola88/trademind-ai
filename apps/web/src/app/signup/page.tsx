import type { Metadata } from "next";
import SignupForm from "@/components/auth/signup-form";

export const metadata: Metadata = { title: "Create account" };
// Read at request time so opening sign-ups needs a setting change, not a rebuild.
export const dynamic = "force-dynamic";

export default function SignupPage() {
  return <SignupForm open={process.env.PUBLIC_SIGNUP_ENABLED === "true"} />;
}
