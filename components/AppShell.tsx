"use client";

import type { SavedGroup } from "@/db/queries/saved-groups";
import type { FormEvent, ReactNode } from "react";
import type { SidebarIconName } from "./SidebarIcon";
import { useEffect, useState } from "react";
import Form from "next/form";
import Link from "next/link";
import { usePathname } from "next/navigation";
import styled from "styled-components";
import { signOut } from "@/actions/auth/actions";
import Modal from "@/components/Modal";
import useAnchoredPopover from "@/lib/hooks/useAnchoredPopover";
import { getInitials } from "@/lib/utils";
import COLORS from "@/styles/colors";
import { dmSans, onest } from "@/styles/fonts";
import styles from "./app-shell.module.css";
import SidebarIcon from "./SidebarIcon";

type AppShellProps = {
  firstName: string;
  lastName: string;
  email: string;
  isAdmin: boolean;
  groups: SavedGroup[];
  children: ReactNode;
};

const routes: {
  href: string;
  label: string;
  icon: SidebarIconName;
  admin?: boolean;
}[] = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/library", label: "Research library", icon: "library" },
  { href: "/admin/users", label: "People", icon: "people", admin: true },
  { href: "/admin/sources", label: "Sources", icon: "sources", admin: true },
];

function routeIsActive(pathname: string, href: string) {
  return (
    pathname === href ||
    (href !== "/" && pathname.startsWith(`${href}/`)) ||
    (href === "/library" &&
      (pathname === "/accidents" || pathname.startsWith("/accidents/")))
  );
}

function SavedGroups({
  groups,
  onNavigate,
}: {
  groups: SavedGroup[];
  onNavigate: () => void;
}) {
  return (
    <details className={styles.savedGroups} open>
      <summary>
        Saved groups <SidebarIcon name="down" size={14} />
      </summary>
      {groups.length > 0 ? (
        <ul className={styles.groupList}>
          {groups.map(group => (
            <li key={group.id}>
              <details className={styles.group}>
                <summary title={group.label}>
                  <SidebarIcon name="down" size={14} />
                  <span className={styles.groupInitial} aria-hidden="true">
                    {Array.from(group.label)[0]?.toUpperCase()}
                  </span>
                  <span className={styles.truncate}>{group.label}</span>
                  {group.item && <span className={styles.groupCount}>1</span>}
                </summary>
                {group.item ? (
                  <Link
                    href={`/accidents/${group.item.id}`}
                    className={styles.groupItem}
                    onClick={onNavigate}
                  >
                    {group.item.title}
                  </Link>
                ) : (
                  <p className={styles.groupItem}>
                    No incidents in this group.
                  </p>
                )}
              </details>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.groupEmpty}>No saved groups yet.</p>
      )}
    </details>
  );
}

export default function AppShell({
  firstName,
  lastName,
  email,
  isAdmin,
  groups,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const menu = useAnchoredPopover();
  const name = `${firstName} ${lastName}`.trim() || email;
  const closeMobileNav = () => setMobileOpen(false);
  const closeSearch = () => setSearchOpen(false);

  useEffect(() => {
    function openOnShortcut(event: KeyboardEvent) {
      if (
        event.key.toLowerCase() === "k" &&
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey
      ) {
        event.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener("keydown", openOnShortcut);
    return () => window.removeEventListener("keydown", openOnShortcut);
  }, []);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    const input = event.currentTarget.elements.namedItem("q");
    if (!(input instanceof HTMLInputElement)) return;
    input.value = input.value.trim();
    if (!input.value) {
      event.preventDefault();
      return;
    }
    closeSearch();
    closeMobileNav();
  }

  return (
    <Canvas
      className={`${dmSans.className} ${onest.variable} ${styles.canvas}`}
      data-desktop-open={desktopOpen}
      data-mobile-open={mobileOpen}
    >
      <aside className={styles.sidebar} aria-label="Atlas sidebar">
        <header className={styles.sidebarHeader}>
          <Link className={styles.brand} href="/" onClick={closeMobileNav}>
            atlas
          </Link>
          <button
            aria-controls="atlas-sidebar-content"
            aria-expanded={desktopOpen}
            aria-label={desktopOpen ? "Collapse sidebar" : "Expand sidebar"}
            className={`${styles.iconButton} ${styles.desktopToggle}`}
            onClick={() => setDesktopOpen(open => !open)}
            type="button"
          >
            <SidebarIcon name="sidebar" />
          </button>
          <button
            aria-controls="atlas-sidebar-content"
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
            className={`${styles.iconButton} ${styles.mobileToggle}`}
            onClick={() => setMobileOpen(open => !open)}
            type="button"
          >
            <SidebarIcon name="sidebar" />
          </button>
        </header>
        <div id="atlas-sidebar-content" className={styles.sidebarContent}>
          <div className={styles.sidebarScroll}>
            <nav className={styles.nav} aria-label="Main">
              <button
                type="button"
                className={styles.navItem}
                aria-label="Search"
                aria-haspopup="dialog"
                aria-keyshortcuts="Meta+K Control+K"
                title={desktopOpen ? undefined : "Search"}
                onClick={() => setSearchOpen(true)}
              >
                <SidebarIcon name="search" />
                <span className={styles.expandedLabel}>Search</span>
                <kbd className={styles.shortcut} aria-hidden="true">
                  ⌘K
                </kbd>
              </button>
              {routes
                .filter(route => !route.admin || isAdmin)
                .map(route => (
                  <Link
                    key={route.href}
                    href={route.href}
                    className={styles.navItem}
                    aria-current={
                      routeIsActive(pathname, route.href) ? "page" : undefined
                    }
                    aria-label={route.label}
                    title={desktopOpen ? undefined : route.label}
                    onClick={closeMobileNav}
                  >
                    <SidebarIcon name={route.icon} />
                    <span className={styles.expandedLabel}>{route.label}</span>
                  </Link>
                ))}
            </nav>
            <SavedGroups groups={groups} onNavigate={closeMobileNav} />
          </div>
          <div className={styles.sidebarFooter}>
            <button
              {...menu.anchorProps}
              className={styles.account}
              type="button"
              aria-label="Account menu"
              aria-expanded={menu.isOpen}
            >
              <span className={styles.avatar} aria-hidden="true">
                {getInitials(firstName, lastName) ||
                  email.slice(0, 1).toUpperCase()}
              </span>
              <span
                className={`${styles.expandedLabel} ${styles.accountIdentity}`}
              >
                <span className={styles.truncate}>{name}</span>
                {isAdmin && <span className={styles.accountRole}>Admin</span>}
              </span>
              <span className={styles.expandedLabel}>
                <SidebarIcon name="account" size={16} />
              </span>
            </button>
            <div {...menu.popoverProps} className={styles.accountMenu}>
              <p className={styles.accountEmail}>{email}</p>
              <Link
                href="/profile"
                onClick={() => {
                  menu.close();
                  closeMobileNav();
                }}
              >
                Profile
              </Link>
              <form action={signOut}>
                <button type="submit">Sign out</button>
              </form>
            </div>
          </div>
        </div>
      </aside>
      <div className={styles.content}>{children}</div>
      <Modal open={searchOpen} onClose={closeSearch} width={540} title="Search">
        <Form
          action="/"
          className={styles.searchForm}
          onSubmit={submitSearch}
          role="search"
        >
          <input
            type="search"
            name="q"
            placeholder="Search patterns, incidents and sources"
            aria-label="Search patterns, incidents and sources"
            maxLength={200}
            required
            data-autofocus
          />
          <button type="submit">Search</button>
        </Form>
      </Modal>
    </Canvas>
  );
}

// Expose the existing shared palette to CSS-module pages in the app shell.
const Canvas = styled.div`
  --atlas-text-subtle: ${COLORS.rdTextSubtle};
  --atlas-text-body: ${COLORS.rdTextBody};
  --atlas-text-ink: ${COLORS.rdTextInk};
  --atlas-text-faint: ${COLORS.rdTextFaint};
  --atlas-border: ${COLORS.rdBorder};
  --atlas-border-strong: ${COLORS.rdBorderStrong};
  --atlas-border-empty: ${COLORS.rdEmptyBorder};
  --atlas-accent: ${COLORS.rdAccent};
  --atlas-accent-tint: ${COLORS.rdAccentTint};
  --atlas-surface: ${COLORS.surface};
  --atlas-warning-text: ${COLORS.atlasWarningText};
  --atlas-danger: ${COLORS.atlasDanger};
  --atlas-panel-divider: ${COLORS.rdPanelDivider};
  --atlas-tag-neutral-tint: ${COLORS.rdTagNeutralTint};
  --atlas-tag-neutral-text: ${COLORS.rdTagNeutralText};
  --atlas-tag-high-tint: ${COLORS.rdTagHighTint};
  --atlas-tag-high-text: ${COLORS.rdTagHighText};
  --atlas-tag-moderate-tint: ${COLORS.rdTagModerateTint};
  --atlas-tag-moderate-text: ${COLORS.rdTagModerateText};
`;

export const Card = styled.main`
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  border: 1px solid ${COLORS.borderDefault};
  border-radius: 24px;
  background: ${COLORS.surface};
  box-shadow:
    0 8px 120px rgba(77, 117, 204, 0.07),
    0 4px 40px -2px rgba(77, 117, 204, 0.07);
`;
