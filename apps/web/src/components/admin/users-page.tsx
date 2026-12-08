"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import type { AdminUserRow } from "@trademind/api/lib/admin/users";
import { Button } from "../ui/button";
import { AdminHeading } from "./admin-shell";
import { AdminTable, TableFilters, useAdminList, type Column } from "./admin-table";
import { ago, day, Pill, planLabel, STATUS_TONE } from "./admin-format";
import { BulkCreateDialog } from "./bulk-create-dialog";
import { CreateAccountDialog } from "./create-account-dialog";

type List = { users: AdminUserRow[]; total: number; page: number; pageSize: number };

const COLUMNS: Column<AdminUserRow>[] = [
  {
    key: "who",
    label: "User",
    sort: "email",
    render: (user) => (
      <span>
        <span className="block text-zinc-100">{user.username ? `@${user.username}` : <span className="text-zinc-500">no username</span>}{user.role !== "user" && <span className="ml-1.5"><Pill tone="brand">{user.role === "superadmin" ? "owner" : "staff"}</Pill></span>}</span>
        <span className="block text-[11px] text-zinc-500">{user.email}</span>
      </span>
    ),
    csv: (user) => user.email,
  },
  { key: "username", label: "Username", sort: "username", render: () => null, csv: (user) => user.username ?? "" },
  { key: "plan", label: "Plan", sort: "plan", render: (user) => planLabel(user), csv: (user) => planLabel(user) },
  { key: "status", label: "Status", sort: "status", render: (user) => <Pill tone={STATUS_TONE[user.status]}>{user.status}</Pill>, csv: (user) => user.status },
  { key: "country", label: "Country", sort: "country", render: (user) => user.country ?? "—", csv: (user) => user.country ?? "" },
  { key: "joined", label: "Joined", sort: "joined", render: (user) => day(user.joinedAt), csv: (user) => user.joinedAt.slice(0, 10) },
  { key: "seen", label: "Last seen", sort: "last_seen", render: (user) => ago(user.lastSeenAt), csv: (user) => user.lastSeenAt ?? "" },
  { key: "active", label: "Active days (30)", sort: "active_days", align: "right", render: (user) => user.activeDays30, csv: (user) => user.activeDays30 },
  { key: "strategies", label: "Strategies", sort: "strategies", align: "right", render: (user) => user.strategies, csv: (user) => user.strategies },
  { key: "tests", label: "Tests (month)", sort: "tests", align: "right", render: (user) => user.testsThisMonth, csv: (user) => user.testsThisMonth },
  { key: "running", label: "Running", sort: "running", align: "right", render: (user) => user.running, csv: (user) => user.running },
  { key: "brokers", label: "Broker", render: (user) => (user.brokers.length ? user.brokers.join(", ") : "—"), csv: (user) => user.brokers.join(" ") },
];
// The username shows inside "User"; its own column exists for sorting and export.
const VISIBLE = COLUMNS.filter((column) => column.key !== "username");

export function UsersPage({ canCreate, canGrantPlans, canMakeStaff }: { canCreate: boolean; canGrantPlans: boolean; canMakeStaff: boolean }) {
  const router = useRouter();
  const { data, error, reload } = useAdminList<List>("/api/admin/users");
  const [creating, setCreating] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [notice, setNotice] = useState("");

  return (
    <div>
      <AdminHeading
        title="Users"
        description="Every account. Click a column to sort; click a row for the full picture."
        actions={(
          <span className="flex items-center gap-2">
            <Link href="/admin/users/feedback" className="text-[12px] text-brand-300 hover:underline">Help &amp; feedback inbox</Link>
            {canCreate && <>
            <Button size="sm" variant="secondary" onClick={() => setBulk(true)}>Create from a list</Button>
            <Button size="sm" onClick={() => setCreating(true)}><UserPlus size={13} aria-hidden="true" /> Create account</Button>
            </>}
          </span>
        )}
      />
      {notice && <p className="mb-3 rounded-md border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 text-[12px] text-emerald-200" role="status">{notice}</p>}
      <TableFilters
        search="Search email, username or name"
        filters={[
          { key: "plan", label: "Plan", options: [["paid", "Pro (paid)"], ["pro", "Pro"], ["comp", "Free Pro"], ["trial", "Trial"], ["free", "Free"]] },
          { key: "status", label: "Status", options: [["active", "Active"], ["unconfirmed", "Unconfirmed"], ["disabled", "Disabled"], ["muted", "Muted"]] },
          { key: "role", label: "Account", options: [["user", "Users"], ["staff", "Staff"], ["superadmin", "Owner"]] },
        ]}
      />
      {error && <p className="mb-2 text-[12px] text-rose-300" role="alert">{error}</p>}
      <AdminTable
        columns={VISIBLE}
        rows={data?.users ?? null}
        total={data?.total ?? 0}
        page={data?.page ?? 1}
        pageSize={data?.pageSize ?? 50}
        defaultSort="joined"
        rowKey={(user) => user.id}
        onRowClick={(user) => router.push(`/admin/users/${user.id}`)}
        exportName="corratrade-users"
      />
      {bulk && <BulkCreateDialog canGrantPlans={canGrantPlans} onClose={() => setBulk(false)} onDone={reload} />}
      {creating && (
        <CreateAccountDialog
          canGrantPlans={canGrantPlans}
          canMakeStaff={canMakeStaff}
          onClose={() => setCreating(false)}
          onCreated={(id, emailSent) => {
            setCreating(false);
            setNotice(emailSent ? "Account created. They have been emailed a link to choose their password." : "Account created. The email could not be sent from here (in development it is printed in the server log); send a password reset from their page.");
            reload();
            router.push(`/admin/users/${id}`);
          }}
        />
      )}
    </div>
  );
}
