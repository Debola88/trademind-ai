import { Landing } from "@/components/marketing/landing/landing";

// Visitors without a session see this page; signed-in users are sent on to the
// app by the proxy. Read at request time so the sign-up button follows the
// PUBLIC_SIGNUP_ENABLED setting.
export const dynamic = "force-dynamic";

export default function Home() {
  return <Landing signupOpen={process.env.PUBLIC_SIGNUP_ENABLED === "true"} />;
}
