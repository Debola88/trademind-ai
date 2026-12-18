"use client";

import { ChevronRight, LogOut, Menu, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { initialsOf } from "./account-status-card";
import { KillSwitch } from "./kill-switch";
import { NotificationBell } from "./notification-bell";

const control = "rounded-full border border-white/10 bg-white/[0.03] text-zinc-200 hover:bg-white/[0.07] hover:text-zinc-50";

type Props = {
  title: string;
  mobileNavOpen: boolean;
  onToggleMobileNav: () => void;
  onOpenSearch: () => void;
  accountEmail: string;
  signingOut: boolean;
  onSignOut: () => void;
};

/** The bar above every page: menu button (phones), breadcrumb, search (the command palette), kill switch, notifications, sign out. */
export function Topbar({ title, mobileNavOpen, onToggleMobileNav, onOpenSearch, accountEmail, signingOut, onSignOut }: Props) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <Button
          variant="ghost"
          size="icon"
          // Phones only: from 761px the sidebar is always on screen.
          className={`h-9 w-9 min-[761px]:hidden ${control}`}
          aria-label={mobileNavOpen ? "Close navigation" : "Open navigation"}
          aria-controls="primary-sidebar"
          aria-expanded={mobileNavOpen}
          onClick={onToggleMobileNav}
        >
          <Menu size={19} />
        </Button>
        <div className="breadcrumbs">
          <span className="hidden sm:inline">Workspace</span>
          <ChevronRight size={14} className="hidden sm:inline" />
          <strong>{title}</strong>
        </div>
      </div>
      <div className="topbar-actions">
        <Button variant="ghost" className={`h-9 gap-2 px-2.5 ${control}`} aria-label="Search pages and strategies (Ctrl+K)" onClick={onOpenSearch}>
          <Search size={17} />
          <span className="hidden font-mono text-[10px] text-zinc-500 md:inline">Ctrl K</span>
        </Button>
        <KillSwitch />
        <NotificationBell />
        <Button variant="ghost" className={`h-9 gap-2 px-3 max-sm:hidden ${control}`} aria-label="Sign out" disabled={signingOut} onClick={onSignOut}>
          <LogOut size={16} />
          <span>{signingOut ? "Signing out…" : "Sign out"}</span>
        </Button>
        <div className="topbar-avatar" aria-hidden="true">{accountEmail ? initialsOf(accountEmail) : ""}</div>
      </div>
    </header>
  );
}
