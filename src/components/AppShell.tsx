import { useEffect, useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Cloud, Download, FileClock, Folder, Gamepad2, HardDrive, HelpCircle, Home, KeyRound,
  LogIn, LogOut, Menu, Monitor, Moon, Settings, ShieldCheck, Sparkles, Sun, UserRound, X,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { McosBadge, McosWordmark } from "@/components/McosLogo";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";

type NavTarget = "/" | "/features" | "/security" | "/cloud" | "/download" | "/support" | "/changelog" | "/game" | "/devices" | "/keys" | "/files" | "/settings" | "/admin" | "/sign-in";
type NavItem = { to: NavTarget; label: string; icon: LucideIcon; motion?: string };

/* Slim icon rail (Jack's ref): main icons only, generous spacing,
   Download pinned near the bottom, hamburger at the very bottom opens
   the full labeled menu with everything else. */
const railPublic: NavItem[] = [
  { to: "/features", label: "Features", icon: Sparkles, motion: "rail-motion-sparkle" },
  { to: "/cloud", label: "McOS Cloud", icon: Cloud, motion: "rail-motion-cloud" },
];
const railAccount: NavItem[] = [
  { to: "/devices", label: "My Devices", icon: Monitor, motion: "rail-motion-lift" },
  { to: "/keys", label: "My Keys", icon: KeyRound, motion: "rail-motion-key" },
  { to: "/files", label: "Cloud Files", icon: Folder, motion: "rail-motion-lift" },
];
const menuPublic: NavItem[] = [
  { to: "/", label: "Home", icon: Home },
  { to: "/features", label: "Features", icon: Sparkles },
  { to: "/security", label: "Security", icon: ShieldCheck },
  { to: "/cloud", label: "McOS Cloud", icon: Cloud },
  { to: "/download", label: "Download", icon: Download },
  { to: "/support", label: "Support", icon: HelpCircle },
  { to: "/changelog", label: "Changelog", icon: FileClock },
  { to: "/game", label: "Ribbon City", icon: Gamepad2 },
];
const menuAccount: NavItem[] = [
  { to: "/devices", label: "My Devices", icon: Monitor },
  { to: "/keys", label: "My Keys", icon: KeyRound },
  { to: "/files", label: "Cloud Files", icon: Folder },
  { to: "/settings", label: "Settings", icon: Settings },
];

function useActive(to: NavTarget) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return to === "/" ? pathname === "/" : pathname.startsWith(to);
}

function RailLink({ item }: { item: NavItem }) {
  const active = useActive(item.to);
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      className={cn("rail-btn", item.motion)}
      data-active={active}
      aria-label={item.label}
      aria-current={active ? "page" : undefined}
    >
      <span className="rail-circle" aria-hidden="true" />
      <Icon className="rail-icon h-[22px] w-[22px]" aria-hidden="true" />
      <span className="rail-tip" role="tooltip">{item.label}</span>
    </Link>
  );
}

function MenuLink({ item, onClick }: { item: NavItem; onClick?: (() => void) | undefined }) {
  const active = useActive(item.to);
  const Icon = item.icon;
  return (
    <Link to={item.to} onClick={onClick} className="menu-item" data-active={active} aria-current={active ? "page" : undefined}>
      <span className="menu-icon"><Icon className="h-5 w-5" aria-hidden="true" /></span>
      <span>{item.label}</span>
    </Link>
  );
}

/* Full labeled menu: everything that is not on the rail, plus account. */
function FullMenu({ onClick }: { onClick?: () => void }) {
  const { user, profile, isAdmin, avatarUrl, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const items = [...menuPublic, ...(user ? menuAccount : [])];
  return (
    <>
      <div className="flex h-[76px] items-center px-5">
        <Link to="/" onClick={onClick} aria-label="McOS home" className="flex items-center gap-3">
          <McosBadge className="h-9 w-9" />
          <span className="text-2xl font-black tracking-[-0.07em]">Mc<span className="gradient-text">OS</span></span>
        </Link>
      </div>
      <nav className="sidebar-nav flex-1 space-y-1 overflow-y-auto overflow-x-hidden px-3 py-2" aria-label="All navigation">
        {items.map((item) => <MenuLink key={item.to} item={item} onClick={onClick} />)}
        {isAdmin ? <MenuLink item={{ to: "/admin", label: "Admin", icon: HardDrive }} onClick={onClick} /> : null}
      </nav>
      <div className="space-y-1 border-t border-border p-3">
        <button type="button" onClick={toggleTheme} className="menu-item w-full">
          <span className="menu-icon">{theme === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</span>
          <span>{theme === "dark" ? "Light theme" : "Dark theme"}</span>
        </button>
        {user ? (
          <>
            <Link to="/settings" onClick={onClick} className="menu-item">
              <span className="menu-icon overflow-hidden">
                {avatarUrl ? <img src={avatarUrl} alt="Your avatar" className="h-full w-full object-cover" /> : <UserRound className="h-5 w-5" />}
              </span>
              <span className="truncate">{profile?.display_name ?? "My account"}</span>
            </Link>
            <button type="button" onClick={() => { void signOut(); onClick?.(); }} className="menu-item w-full">
              <span className="menu-icon"><LogOut className="h-5 w-5" /></span>
              <span>Sign out</span>
            </button>
          </>
        ) : <MenuLink item={{ to: "/sign-in", label: "Sign in", icon: LogIn }} onClick={onClick} />}
      </div>
    </>
  );
}

function Rail({ menuOpen, onToggleMenu }: { menuOpen: boolean; onToggleMenu: () => void }) {
  const { user } = useAuth();
  const homeActive = useActive("/");
  return (
    <div className="flex h-full flex-col items-center py-4">
      <Link to="/" className="rail-btn rail-motion-badge" data-active={homeActive} aria-label="McOS home" aria-current={homeActive ? "page" : undefined}>
        <span className="rail-circle" aria-hidden="true" />
        <McosBadge className="rail-icon h-8 w-8" />
        <span className="rail-tip" role="tooltip">Home</span>
      </Link>
      <nav className="mt-6 flex flex-col items-center gap-2" aria-label="Main navigation">
        {railPublic.map((item) => <RailLink key={item.to} item={item} />)}
        {user ? (
          <>
            <span className="rail-divider" aria-hidden="true" />
            {railAccount.map((item) => <RailLink key={item.to} item={item} />)}
          </>
        ) : null}
      </nav>
      <div className="mt-auto flex flex-col items-center gap-2">
        <RailLink item={{ to: "/download", label: "Download", icon: Download, motion: "rail-motion-download" }} />
        <span className="rail-divider" aria-hidden="true" />
        <button
          type="button"
          onClick={onToggleMenu}
          className="rail-btn rail-motion-menu"
          data-active={menuOpen}
          aria-label={menuOpen ? "Close full menu" : "Open full menu"}
          aria-expanded={menuOpen}
        >
          <span className="rail-circle" aria-hidden="true" />
          {menuOpen ? <X className="rail-icon h-[22px] w-[22px]" aria-hidden="true" /> : <Menu className="rail-icon h-[22px] w-[22px]" aria-hidden="true" />}
          <span className="rail-tip" role="tooltip">{menuOpen ? "Close menu" : "All options"}</span>
        </button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);       // mobile drawer
  const [menuOpen, setMenuOpen] = useState(false); // desktop full menu
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  useEffect(() => { setMenuOpen(false); }, [pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);
  return (
    <div className="min-h-screen">
      {/* Desktop slim icon rail */}
      <aside className="sidebar-panel fixed inset-y-0 left-0 z-40 hidden w-[72px] md:block" aria-label="McOS sidebar">
        <Rail menuOpen={menuOpen} onToggleMenu={() => setMenuOpen((v) => !v)} />
      </aside>
      {/* Desktop full labeled menu, opened by the hamburger */}
      {menuOpen ? (
        <>
          <div className="fixed inset-0 z-30 hidden bg-background/40 backdrop-blur-[2px] md:block" onClick={() => setMenuOpen(false)} aria-hidden="true" />
          <aside className="sidebar-panel rail-menu-panel fixed inset-y-0 left-[72px] z-40 hidden w-[280px] flex-col md:flex" aria-label="McOS full menu">
            <FullMenu onClick={() => setMenuOpen(false)} />
          </aside>
        </>
      ) : null}
      {/* Mobile drawer (unchanged behavior, full labeled menu) */}
      {open ? <div className="fixed inset-0 z-50 bg-background/60 backdrop-blur-sm md:hidden" onClick={() => setOpen(false)} aria-hidden="true" /> : null}
      <aside className={cn("sidebar-drawer sidebar-panel fixed inset-y-0 left-0 z-50 flex w-[280px] flex-col transition-transform duration-300 ease-out md:hidden", open ? "translate-x-0" : "-translate-x-full")} aria-label="McOS menu" aria-hidden={!open}>
        <button type="button" onClick={() => setOpen(false)} className="absolute right-3 top-4 rounded-xl p-3" aria-label="Close menu"><X className="h-6 w-6" /></button>
        <FullMenu onClick={() => setOpen(false)} />
      </aside>
      <div className="md:pl-[72px]">
        <main>{children}</main>
        <footer className="mx-auto flex w-[min(100%-2rem,88rem)] flex-col gap-4 border-t border-border py-8 text-sm text-muted-foreground sm:flex-row sm:flex-wrap sm:items-center sm:justify-between md:pb-8">
          <div><McosWordmark className="scale-75 origin-left" badge={false} /><p className="mt-2">Mc|Tech|Labs · © {new Date().getFullYear()} Mc|Tech|Labs</p></div>
          <nav className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Legal and support"><Link to="/privacy" className="hover:text-foreground">Privacy</Link><Link to="/terms" className="hover:text-foreground">Terms</Link><Link to="/support" className="hover:text-foreground">Contact & support</Link></nav>
        </footer>
      </div>
      <nav className="sidebar-panel fixed inset-x-0 bottom-0 z-40 grid h-[76px] grid-cols-5 border-t border-border px-2 pb-[env(safe-area-inset-bottom)] md:hidden" aria-label="Quick navigation">
        {[{ to: "/", label: "Home", icon: Home }, { to: "/features", label: "Features", icon: Sparkles }, { to: "/download", label: "Download", icon: Download }, { to: "/support", label: "Support", icon: HelpCircle }].map((item) => {
          const Icon = item.icon;
          return <Link key={item.to} to={item.to as NavTarget} className="flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-muted-foreground"><Icon className="h-5 w-5" />{item.label}</Link>;
        })}
        <button type="button" onClick={() => setOpen(true)} className="flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-muted-foreground" aria-label="Open all navigation"><Menu className="h-5 w-5" />Menu</button>
      </nav>
    </div>
  );
}
