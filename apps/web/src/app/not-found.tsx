import Link from "next/link";

export const metadata = { title: "Page not found | CorraTrade" };

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center bg-[#0b0d10] px-6 text-center text-[#e8eaed]">
      <div>
        <p className="text-sm font-medium uppercase tracking-[0.2em] text-[#b6f24a]">404</p>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight">This page does not exist</h1>
        <p className="mx-auto mt-3 max-w-sm text-sm text-[#9aa0a6]">The link may be old or mistyped. Nothing was changed on your account.</p>
        <Link href="/" className="mt-8 inline-flex h-11 items-center rounded-lg bg-[#b6f24a] px-6 text-sm font-semibold text-[#0b0d07] hover:opacity-90">
          Go to CorraTrade
        </Link>
      </div>
    </main>
  );
}
