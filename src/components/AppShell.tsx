import { useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Cloud, Download, FileClock, Folder, HardDrive, HelpCircle, Home, KeyRound,
  LogIn, Menu, Monitor, Moon, Settings, ShieldCheck, Sparkles, Sun, UserRound, X,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { McosBadge, McosWordmark } from "@/components/McosLogo";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";

type NavTarget = "/" | "/features" | "/security" | "/cloud" | "/download" | "/support" | "/changelog" | "/devices" | "/keys" | "/files" | "/settings" | "/admin" | "/sign-in";
type NavItem = { to: NavTarget; label: string; icon: LucideIcon };
const publicItems: NavItem[] = [
  { to: "/", label: "Home", icon: Home },
  { to: "/features", label: "Features", icon: Sparkles },
  { to: "/security", label: "Security", icon: ShieldCheck },
  { to: "/cloud", label: "McOS Cloud", icon: Cloud },
  { to: "/download", label: "Download", icon: Download },
  { to: "/support", label: "Support", icon: HelpCircle },
  { to: "/changelog", label: "Changelog", icon: FileClock },
];
const accountItems: NavItem[] = [
  { to: "/devices", label: "My Devices", icon: Monitor },
  { to: "/keys", label: "My Keys", icon: KeyRound },
  { to: "/files", label: "Cloud Files", icon: Folder },
  { to: "/settings", label: "Settings", icon: Settings },
];

function NavLink({ item, onClick }: { item: NavItem; onClick?: (() => void) | undefined }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const active = item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
  const Icon = item.icon;
  return (
    <Link to={item.to} onClick={onClick} className="nav-item" data-active={active} title={item.label} aria-current={active ? "page" : undefined}>
      <span className="nav-icon"><Icon className="h-5 w-5" aria-hidden="true" /></span>
      <span className="sidebar-label">{item.label}</span>
    </Link>
  );
}

function Navigation({ onClick }: { onClick?: () => void }) {
  const { user, profile, isAdmin, avatarUrl, avatarUrl: avatar, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const items = [...publicItems, ...(user ? accountItems : [])];
  return (
    <>
      <div className="flex h-[76px] items-center overflow-hidden px-3.5">
        <Link to="/" onClick={onClick} aria-label="McOS home" className="flex items-center gap-3">
          <McosBadge /><span className="sidebar-label text-2xl font-black tracking-[-0.07em]">Mc<span className="gradient-text">OS</span></span>
        </Link>
      </div>
      <nav className="sidebar-nav flex-1 space-y-1 overflow-y-auto overflow-x-hidden px-3 py-3" aria-label="Main navigation">
        {items.map((item) => <NavLink key={item.to} item={item} onClick={onClick} />)}
        {isAdmin ? <NavLink item={{ to: "/admin", label: "Admin", icon: HardDrive }} onClick={onClick} /> : null}
      </nav>
      <div className="space-y-2 overflow-hidden border-t border-border p-3">
        <button type="button" onClick={toggleTheme} className="nav-item w-full" title={theme === "dark" ? "Use light theme" : "Use dark theme"}>
          <span className="nav-icon">{theme === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</span>
          <span className="sidebar-label">{theme === "dark" ? "Light theme" : "Dark theme"}</span>
        </button>
        {user ? (
          <div className="flex items-center gap-1">
            <Link to="/settings" onClick={onClick} className="nav-item min-w-0 flex-1" title={profile?.display_name ?? "Your account"}>
              <span className="nav-icon overflow-hidden">{avatar ? <img src={avatarUrl ?? ""} alt="Your avatar" className="h-full w-full object-cover" /> : <UserRound className="h-5 w-5" />}</span>
              <span className="sidebar-label truncate">{profile?.display_name ?? "My account"}</span>
            </Link>
            <button type="button" onClick={() => { void signOut(); onClick?.(); }} className="sidebar-label shrink-0 rounded-lg px-1 text-xs text-muted-foreground underline" title="Sign out">Sign out</button>
          </div>
        ) : <NavLink item={{ to: "/sign-in", label: "Sign in", icon: LogIn }} onClick={onClick} />}
      </div>
    </>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen">
      <aside className="sidebar-shell sidebar-panel fixed inset-y-0 left-0 z-40 hidden w-[76px] flex-col overflow-hidden transition-[width] duration-300 ease-out hover:w-[244px] focus-within:w-[244px] md:flex">
        <Navigation />
      </aside>
      {open ? <div className="fixed inset-0 z-50 bg-background/60 backdrop-blur-sm md:hidden" onClick={() => setOpen(false)} aria-hidden="true" /> : null}
      <aside className={cn("sidebar-drawer sidebar-panel fixed inset-y-0 left-0 z-50 flex w-[280px] flex-col transition-transform duration-300 ease-out md:hidden", open ? "translate-x-0" : "-translate-x-full")} aria-label="McOS menu" aria-hidden={!open}>
        <button type="button" onClick={() => setOpen(false)} className="absolute right-3 top-4 rounded-xl p-3" aria-label="Close menu"><X className="h-6 w-6" /></button>
        <Navigation onClick={() => setOpen(false)} />
      </aside>
      <div className="md:pl-[76px]">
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
