import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Cloud, Download, Monitor, Settings2, Sparkles } from "lucide-react";
import { contentQuery, latestReleaseQuery } from "@/lib/queries";
import { pageHead } from "@/lib/head";
import { McosBadge, McosWordmark } from "@/components/McosLogo";
import { ContentBlocks } from "@/components/ContentBlocks";
import { Button } from "@/components/ui/button";
import { formatBytes, formatDate } from "@/lib/format";

export const Route = createFileRoute("/")({
  loader: async ({ context }) => { await Promise.all([context.queryClient.ensureQueryData(contentQuery("home")), context.queryClient.ensureQueryData(latestReleaseQuery())]); },
  head: () => pageHead("McOS — A fresh start for the computer you already have", "Meet McOS by Mc|Tech|Labs: a friendly, fast, Windows-familiar Linux OS for old people and old PCs."),
  component: HomePage,
});

function HomePage() {
  const { data: blocks } = useSuspenseQuery(contentQuery("home"));
  const { data: release } = useSuspenseQuery(latestReleaseQuery());
  const hero = blocks.find((block) => block.section === "hero");
  const why = blocks.find((block) => block.section === "why");
  return <div className="page-shell">
    <section className="grid min-h-[calc(100vh-8rem)] items-center gap-12 py-10 lg:grid-cols-[1.02fr_.98fr] lg:py-16">
      <div className="relative z-10">
        <McosWordmark className="mb-9" />
        <p className="eyebrow">By Mc|Tech|Labs · Built on Linux</p>
        <h1 className="mt-5 max-w-4xl text-5xl font-black leading-[.99] tracking-[-0.06em] sm:text-6xl xl:text-[5.25rem]">{hero?.title ?? "A fresh start for the computer you already have."}</h1>
        <p className="mt-7 max-w-2xl text-xl leading-9 text-muted-foreground sm:text-2xl">{hero?.body}</p>
        <div className="mt-9 flex flex-col gap-3 sm:flex-row">
          <Button asChild className="gradient-button h-14 rounded-2xl px-7 text-lg" size="lg"><Link to="/download"><Download className="h-5 w-5" />Download McOS<ArrowRight className="h-5 w-5" /></Link></Button>
          <Button asChild variant="outline" className="h-14 rounded-2xl px-7 text-lg" size="lg"><Link to="/features">See features</Link></Button>
        </div>
        <div className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-muted-foreground"><span className="inline-flex items-center gap-2"><Check className="h-4 w-4 text-success" />2 GB RAM minimum</span><span className="inline-flex items-center gap-2"><Check className="h-4 w-4 text-success" />Use it without a key</span><span className="inline-flex items-center gap-2"><Check className="h-4 w-4 text-success" />No ads or tracking</span></div>
      </div>
      <div className="relative mx-auto w-full max-w-2xl lg:mx-0" role="img" aria-label="Illustration of the McOS desktop with a welcome window and Dynamic Island">
        <McosBadge className="absolute -right-2 -top-8 z-20 h-24 w-24 animate-float-slow drop-shadow-2xl sm:h-32 sm:w-32" />
        <div className="os-window rotate-[1.5deg] p-2.5">
          <div className="os-wallpaper relative aspect-[1.25] overflow-hidden rounded-[18px] p-4 sm:p-6">
            <div className="os-island absolute left-1/2 top-4 flex -translate-x-1/2 items-center gap-3 px-5 py-2.5 text-xs"><span className="h-2 w-2 rounded-full bg-success" />McOS is ready <Cloud className="h-4 w-4" /></div>
            <div className="absolute left-[12%] top-[25%] w-[68%] overflow-hidden rounded-2xl border border-border bg-card/90 shadow-2xl backdrop-blur-xl">
              <div className="flex items-center gap-2 border-b border-border px-4 py-3"><span className="h-2.5 w-2.5 rounded-full bg-destructive" /><span className="h-2.5 w-2.5 rounded-full bg-warning" /><span className="h-2.5 w-2.5 rounded-full bg-success" /><span className="ml-2 text-xs text-muted-foreground">Welcome</span></div>
              <div className="p-5 sm:p-7"><McosWordmark className="scale-75 origin-left" /><p className="mt-3 text-lg font-bold sm:text-2xl">Your PC feels new again.</p><p className="mt-2 text-xs text-muted-foreground sm:text-sm">Everything is where you expect it.</p><div className="mt-5 h-2 overflow-hidden rounded-full bg-muted"><div className="progress-fill w-4/5" /></div></div>
            </div>
            <div className="os-taskbar absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-3 rounded-2xl p-2.5"><McosBadge className="h-8 w-8" /><span className="rounded-xl bg-card p-2"><Monitor className="h-5 w-5" /></span><span className="rounded-xl bg-card p-2"><Cloud className="h-5 w-5" /></span><span className="rounded-xl bg-card p-2"><Settings2 className="h-5 w-5" /></span></div>
          </div>
        </div>
      </div>
    </section>

    <section className="py-12" aria-labelledby="highlights"><div className="mb-8 flex items-end justify-between gap-4"><div><p className="eyebrow">Less waiting. More doing.</p><h2 id="highlights" className="mt-3 text-4xl font-black tracking-tight">Made to feel easy.</h2></div><Sparkles className="hidden h-10 w-10 text-muted-foreground sm:block" /></div><ContentBlocks blocks={blocks} section="highlight" /></section>

    <section className="grid gap-8 py-16 lg:grid-cols-[.9fr_1.1fr] lg:items-center">
      <div><p className="eyebrow">Why McOS</p><h2 className="mt-4 text-4xl font-black leading-tight tracking-tight sm:text-5xl">{why?.title}</h2></div>
      <div className="glass-panel p-8 sm:p-10"><p className="text-xl leading-9 text-muted-foreground">{why?.body}</p><Button asChild variant="link" className="mt-5 h-auto p-0 text-lg"><Link to="/security">See how McOS protects you<ArrowRight className="h-5 w-5" /></Link></Button></div>
    </section>

    <section className="glass-panel relative overflow-hidden p-8 sm:p-10 lg:p-12">
      <div className="absolute inset-x-0 top-0 h-1 bg-[image:var(--mcos-gradient)]" />
      <div className="grid gap-8 lg:grid-cols-[1fr_auto] lg:items-center"><div><p className="eyebrow">Latest release</p>{release ? <><h2 className="mt-3 text-4xl font-black tracking-tight">McOS {release.version}</h2><p className="mt-3 text-lg text-muted-foreground">Released {formatDate(release.released_at)}{release.iso_size_bytes ? ` · ${formatBytes(release.iso_size_bytes)}` : ""}</p><p className="mt-5 max-w-3xl whitespace-pre-line text-lg leading-8 text-muted-foreground">{release.notes}</p></> : <><h2 className="mt-3 text-4xl font-black tracking-tight">The first release is being prepared.</h2><p className="mt-4 max-w-2xl text-lg leading-8 text-muted-foreground">There is no published ISO yet. This page will show the real version, notes, file size, and checksum as soon as Mc|Tech|Labs publishes them.</p></>}</div><Button asChild variant="outline" size="lg" className="rounded-2xl"><Link to="/changelog">Read the changelog<ArrowRight className="h-5 w-5" /></Link></Button></div>
    </section>

    <section className="py-20 text-center sm:py-28"><McosBadge className="mx-auto h-20 w-20" /><h2 className="mx-auto mt-7 max-w-3xl text-4xl font-black tracking-tight sm:text-6xl">Give your old PC a better next chapter.</h2><p className="mx-auto mt-5 max-w-2xl text-xl leading-8 text-muted-foreground">Download McOS, make a USB installer, and see how friendly a fresh start can be.</p><Button asChild className="gradient-button mt-8 h-14 rounded-2xl px-8 text-lg"><Link to="/download"><Download className="h-5 w-5" />Download McOS</Link></Button></section>
  </div>;
}
