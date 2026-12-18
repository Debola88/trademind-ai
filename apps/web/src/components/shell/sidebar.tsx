"use client";

import { useEffect, useRef, useState, type TouchEvent } from "react";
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

/**
 * Swipe-to-close for the phone drawer: the drawer and the scrim follow a
 * leftward drag, and letting go past a third of its width (or with a quick
 * flick) closes it; otherwise it springs back. Vertical drags scroll as usual.
 */
function useSwipeToClose(open: boolean, onClose: () => void) {
  const drawer = useRef<HTMLElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ x: number; y: number; at: number; dx: number; horizontal: boolean | null } | null>(null);

  const reset = () => {
    drawer.current?.classList.remove("sidebar-dragging");
    if (drawer.current) drawer.current.style.transform = "";
    if (scrim.current) {
      scrim.current.style.opacity = "";
      scrim.current.style.transition = "";
    }
  };

  // Clean up if the drawer closes some other way mid-drag.
  useEffect(() => {
    if (!open) {
      gesture.current = null;
      reset();
    }
  }, [open]);

  return {
    drawer,
    scrim,
    handlers: {
      onTouchStart(event: TouchEvent) {
        if (!open || event.touches.length !== 1) return;
        const touch = event.touches[0];
        gesture.current = { x: touch.clientX, y: touch.clientY, at: Date.now(), dx: 0, horizontal: null };
      },
      onTouchMove(event: TouchEvent) {
        const current = gesture.current;
        if (!current) return;
        const touch = event.touches[0];
        const dx = touch.clientX - current.x;
        const dy = touch.clientY - current.y;
        // Decide the direction once the finger has moved a little.
        if (current.horizontal === null) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
          current.horizontal = Math.abs(dx) > Math.abs(dy);
          if (current.horizontal) drawer.current?.classList.add("sidebar-dragging");
        }
        if (!current.horizontal) return;
        current.dx = Math.min(0, dx);
        const width = drawer.current?.offsetWidth ?? 280;
        if (drawer.current) drawer.current.style.transform = `translateX(${current.dx}px)`;
        if (scrim.current) {
          scrim.current.style.transition = "none";
          scrim.current.style.opacity = String(Math.max(0, 1 + current.dx / width));
        }
      },
      onTouchEnd() {
        const current = gesture.current;
        gesture.current = null;
        if (!current?.horizontal) return;
        const width = drawer.current?.offsetWidth ?? 280;
        const speed = Math.abs(current.dx) / Math.max(1, Date.now() - current.at);
        reset();
        if (current.dx < -width / 3 || (current.dx < -24 && speed > 0.5)) onClose();
      },
      onTouchCancel() {
        gesture.current = null;
        reset();
      },
    },
  };
}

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
  const swipe = useSwipeToClose(mobileOpen, onCloseMobile);
  return (
    <>
      {/* Always mounted so it can fade in and out with the drawer; hidden beyond phone width. */}
      <div ref={swipe.scrim} aria-hidden="true" className={cx("mobile-scrim", mobileOpen && "mobile-scrim-open")} onClick={onCloseMobile} />
      <aside
        ref={swipe.drawer}
        id="primary-sidebar"
        aria-label="Primary navigation"
        className={cx("sidebar", collapsed && "sidebar-collapsed", mobileOpen && "sidebar-mobile-open")}
        {...swipe.handlers}
      >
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
                      // Menu pages load when opened, not all at once in the background.
                      prefetch={false}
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
              {/* The top bar has Sign out from tablet width up; on a phone it lives here. */}
              <Button variant="ghost" size="icon" className={`${iconButton} sm:hidden`} aria-label="Sign out" disabled={signingOut} onClick={onSignOut}>
                <LogOut size={16} />
              </Button>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
