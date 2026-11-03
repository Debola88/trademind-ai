import { BRAND_NAME } from "@trademind/shared/brand";
import type { Metadata } from "next";
import LoginForm from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: `Sign in to your ${BRAND_NAME} workspace.`,
};
// Read at request time so the sign-up link follows the PUBLIC_SIGNUP_ENABLED setting.
export const dynamic = "force-dynamic";

export default function LoginPage() {
  return <LoginForm signupOpen={process.env.PUBLIC_SIGNUP_ENABLED === "true"} />;
}
