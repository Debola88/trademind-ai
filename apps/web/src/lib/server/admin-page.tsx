import { cookies } from "next/headers";
import Link from "next/link";
import { authCookieName, getAuthenticatedUser, type AuthUser } from "@trademind/api/lib/auth";
import { isTwoFactorEnabled } from "@trademind/api/lib/two-factor/store";
import { can, isStaff, tabOf } from "@trademind/shared/permissions";

/** The signed-in user for a server-rendered admin page, or null. */
export async function adminPageUser(): Promise<AuthUser | null> {
  const store = await cookies();
  return getAuthenticatedUser(store.get(authCookieName)?.value).catch(() => null);
}

function Refusal({ title, body, link }: { title: string; body: string; link?: { href: string; label: string } }) {
  return (
    <section className="mx-auto mt-16 max-w-md rounded-xl border border-zinc-800 bg-zinc-950/60 p-6 text-center">
      <h1 className="text-[15px] font-semibold text-zinc-100">{title}</h1>
      <p className="mt-2 text-[12px] leading-5 text-zinc-400">{body}</p>
      {link && <Link href={link.href} className="mt-4 inline-block text-[12px] text-brand-300 hover:underline">{link.label}</Link>}
    </section>
  );
}

/**
 * What to show instead of an admin page when the person may not see it, or
 * null when they may. Every admin page calls this on the server: hiding a
 * sidebar tab is never the protection.
 */
export async function adminPageRefusal(permission: string) {
  const user = await adminPageUser();
  if (!user || !isStaff(user)) {
    return <Refusal title="Staff only" body="This area is for CorraTrade staff." link={{ href: "/overview", label: "Back to the app" }} />;
  }
  if (!(await isTwoFactorEnabled(user.id).catch(() => false))) {
    return (
      <Refusal
        title="Turn on two-step sign-in"
        body="The admin console needs two-step sign-in, so a stolen password alone can never reach it."
        link={{ href: "/settings#security", label: "Set it up in Settings" }}
      />
    );
  }
  if (!can(user, permission)) {
    const tab = tabOf(permission);
    return <Refusal title="No access" body={`You do not have access to ${tab ? tab.label : "this page"}. Ask the owner to give it to you.`} />;
  }
  return null;
}
