"use client";

import { useEffect, useState } from "react";

/**
 * The signed-in account's email, and signing out. Sends the browser to the
 * sign-in page when the session has ended.
 */
export function useAccount({ onSignOutFailed }: { onSignOutFailed: (message: string) => void }) {
  const [email, setEmail] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401) {
          window.location.assign("/login");
          return null;
        }
        if (!response.ok) throw new Error("Unable to load the signed-in account.");
        return response.json() as Promise<{ user?: { email?: string } }>;
      })
      .then((payload) => {
        if (active && typeof payload?.user?.email === "string") setEmail(payload.user.email);
      })
      // A request cut short by leaving the page is not worth reporting.
      .catch((error: unknown) => active && console.error("Unable to load the signed-in account.", error));
    return () => {
      active = false;
    };
  }, []);

  async function signOut() {
    setSigningOut(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Sign-out request failed.");
      window.location.assign("/login");
    } catch {
      onSignOutFailed("Unable to sign out right now. Please try again.");
      setSigningOut(false);
    }
  }

  return { email, signingOut, signOut };
}
