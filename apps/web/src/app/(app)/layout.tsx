import { AppShell } from "@/components/shell/app-shell";

// Every signed-in page shares this layout, so the sidebar, top bar and the
// data the pages share are loaded once and kept while the user navigates.
// The (app) folder groups the routes without changing their addresses.
export default function SignedInLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
