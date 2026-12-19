import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Outlet, Link, createRootRouteWithContext, useRouter, HeadContent, Scripts, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { AuthProvider } from "@/components/AuthProvider";
import { ThemeProvider } from "@/components/ThemeProvider";
import { AppShell } from "@/components/AppShell";
import { Toaster } from "@/components/ui/sonner";
import { McosWordmark } from "@/components/McosLogo";

function NotFoundComponent() {
  return <div className="page-shell flex min-h-[80vh] items-center justify-center"><div className="glass-panel max-w-xl p-10 text-center"><McosWordmark className="justify-center" /><p className="mt-10 text-7xl font-black gradient-text">404</p><h1 className="mt-4 text-3xl font-black">This page is not here.</h1><p className="mt-3 text-lg text-muted-foreground">The link may be old, or the page may have moved.</p><Link to="/" className="gradient-button mt-7 inline-flex rounded-xl px-6 py-3">Go to McOS home</Link></div></div>;
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  useEffect(() => { reportLovableError(error, { boundary: "tanstack_root_error_component" }); }, [error]);
  return <div className="page-shell flex min-h-[80vh] items-center justify-center"><div className="glass-panel max-w-xl p-10 text-center"><h1 className="text-3xl font-black">This page did not load.</h1><p className="mt-4 text-lg leading-8 text-muted-foreground">Nothing you saved is lost. Try loading the page again, or return home.</p><div className="mt-7 flex justify-center gap-3"><button className="gradient-button rounded-xl px-6 py-3" onClick={() => { void router.invalidate(); reset(); }}>Try again</button><Link to="/" className="rounded-xl border border-border px-6 py-3">Go home</Link></div></div></div>;
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" }, { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "McOS — A fresh start for your PC" },
      { name: "description", content: "McOS is the friendly, fast, Windows-familiar Linux operating system for old people and old PCs, by Mc|Tech|Labs." },
      { name: "author", content: "Mc|Tech|Labs" }, { name: "theme-color", content: "#0b1020" },
      { property: "og:title", content: "McOS — A fresh start for your PC" },
      { property: "og:description", content: "A friendly, fast, Windows-familiar operating system built on Linux." },
      { property: "og:type", content: "website" }, { property: "og:image", content: "https://getmcos.lovable.app/favicon.svg" }, { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "stylesheet", href: appCss }, { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" }, { rel: "apple-touch-icon", href: "/favicon.svg" }, { rel: "mask-icon", href: "/favicon.svg", color: "#0090ff" }],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return <html lang="en" className="dark"><head><HeadContent /></head><body>{children}<Scripts /></body></html>;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useEffect(() => {
    const kill = () => document.querySelectorAll('#lovable-badge,[id*="lovable-badge"],[class*="lovable-badge"]').forEach((e) => e.remove());
    kill();
    const o = new MutationObserver(kill);
    o.observe(document.body, { childList: true, subtree: true });
    return () => o.disconnect();
  }, []);
  return <QueryClientProvider client={queryClient}><ThemeProvider><AuthProvider><AppShell><Outlet /></AppShell><Toaster richColors position="bottom-right" /></AuthProvider></ThemeProvider></QueryClientProvider>;
}
