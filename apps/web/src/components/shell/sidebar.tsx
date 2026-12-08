"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { LogOut, PanelLeftClose, PanelLeftOpen, Settings, ShieldCheck, X } from "lucide-react";
import { BRAND_NAME } from "@trademind/shared/brand";
import type { PageId } from "@trademind/shared/trademind-types";
import { cx } from "@/components/pages/shared";
import { Button } from "@/components/ui/button";
import { useAccountRole } from "@/lib/client/use-features";
import { AccountStatusCard, initialsOf } from "./account-status-card";
import { isNavItemActive, navGroups, pageRouteMap } from "./navigation";

const iconButton = "h-8 w-8 rounded-full border border-white/10 bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-50";

/** Phone width ends here: the same breakpoint as the stylesheet (max-width: 760px) and the top bar menu button. */
const WIDE = "(min-width: 761px)";

/**
 * The phone-width navigation drawer: closes on Escape and when the window
 * grows past phone width, and stops the page behind it scrolling while open.
 */
export function useMobileNav() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", closeOnEscape);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  useEffect(() => {
    const wide = window.matchMedia(WIDE);
    const closeWhenWide = () => wide.matches && setOpen(false);
    closeWhenWide();
    wide.addEventListener("change", closeWhenWide);
    return () => wide.removeEventListener("change", closeWhenWide);
  }, []);

  return [open, setOpen] as const;
}

type Props = {
  page: PageId;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  /** A sidebar link was followed (the link itself changes the address). */
  onNavigate: (page: PageId) => void;
  onOpenSettings: () => void;
  showCommunity: boolean;
  accountEmail: string;
  signingOut: boolean;
  onSignOut: () => void;
};

export function Sidebar({ page, collapsed, onToggleCollapsed, mobileOpen, onCloseMobile, onNavigate, onOpenSettings, showCommunity, accountEmail, signingOut, onSignOut }: Props) {
  const expanded = !collapsed || mobileOpen;
  // Staff and the owner get a way into the admin console (which checks access itself).
  const role = useAccountRole();
  const team = role === "staff" || role === "superadmin";
  // Phone drawer: focus moves to its close button when it opens, and back to
  // whatever opened it (the top bar menu button) when it closes.
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!mobileOpen) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => closeButton.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      if (opener?.isConnected && opener.offsetParent !== null) opener.focus();
    };
  }, [mobileOpen]);
  return (
    <>
      {mobileOpen && <div aria-hidden="true" className="mobile-scrim" onClick={onCloseMobile} />}
      <aside id="primary-sidebar" aria-label="Primary navigation" className={cx("sidebar", collapsed && "sidebar-collapsed", mobileOpen && "sidebar-mobile-open")}>
        <div className="brand-row">
          <div className="brand-mark" aria-hidden="true">c</div>
          {expanded && (
            <div className="brand-copy">
              <strong aria-label={BRAND_NAME}>
                corra<span>trade</span>
              </strong>
            </div>
          )}
          {mobileOpen ? (
            // Phone drawer: this button closes it.
            <Button variant="ghost" size="icon" className={cx("sidebar-collapse", iconButton)} aria-label="Close navigation" aria-controls="primary-sidebar" onClick={onCloseMobile} ref={closeButton}>
              <X size={16} />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              className={cx("sidebar-collapse", iconButton)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
              onClick={onToggleCollapsed}
            >
              {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </Button>
          )}
        </div>
        <div className="sidebar-scroll">
          {navGroups
            .filter((group) => group.label !== "COMMUNITY" || showCommunity)
            .map((group) => (
              <div className="nav-group" key={group.label}>
                {expanded && <div className="nav-label">{group.label}</div>}
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isNavItemActive(item.id, page);
                  return (
                    <Link
                      key={item.id}
                      href={pageRouteMap[item.id]}
                      title={collapsed ? item.label : undefined}
                      onClick={() => onNavigate(item.id)}
                      className={cx("nav-item", active && "active")}
                      aria-current={active ? "page" : undefined}
                    >
                      <Icon size={17} />
                      {expanded && <span>{item.label}</span>}
                      {expanded && active && <span className="active-indicator" />}
                    </Link>
                  );
                })}
              </div>
            ))}
          {team && (
            <div className="nav-group">
              {expanded && <div className="nav-label">TEAM</div>}
              <Link href="/admin" title={collapsed && !mobileOpen ? "Admin console" : undefined} onClick={onCloseMobile} className="nav-item">
                <ShieldCheck size={17} />
                {expanded && <span>Admin console</span>}
              </Link>
            </div>
          )}
        </div>
        {expanded && (
          <div className="sidebar-bottom">
            <AccountStatusCard />
            <div className="profile-row">
              <div className="avatar">{accountEmail ? initialsOf(accountEmail) : ""}</div>
              <div className="profile-copy">
                <strong title={accountEmail || "Signed-in account"}>{accountEmail || "Signed-in account"}</strong>
                <small>Signed in</small>
              </div>
              <Button variant="ghost" size="icon" className={iconButton} aria-label="Open settings" onClick={onOpenSettings}>
                <Settings size={16} />
              </Button>
              <Button variant="ghost" size="icon" className={iconButton} aria-label="Sign out" disabled={signingOut} onClick={onSignOut}>
                <LogOut size={16} />
              </Button>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
