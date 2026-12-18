import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { CalendarDays, Download, FileClock } from "lucide-react";
import { releasesQuery } from "@/lib/queries";
import { pageHead } from "@/lib/head";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/States";
import { Button } from "@/components/ui/button";
import { formatBytes, formatDate } from "@/lib/format";

export const Route = createFileRoute("/changelog")({
  loader: ({ context }) => context.queryClient.ensureQueryData(releasesQuery()),
  head: () => pageHead("McOS Changelog — Every release, plainly explained", "Read published McOS versions, release dates, notes, download sizes, and links to the current signed-in download."),
  component: ChangelogPage,
});

function ChangelogPage() {
  const { data: releases } = useSuspenseQuery(releasesQuery());
  return <div className="page-shell"><PageHeader eyebrow="Changelog" title="What changed, in plain language." description="Every published McOS release appears here, newest first, with its own notes and download details." />{releases.length === 0 ? <EmptyState title="No releases published yet" body="When Mc|Tech|Labs publishes the first real McOS release, its version, date, notes, and download details will appear here." action={<Button asChild variant="outline"><Link to="/download">Check Download</Link></Button>} /> : <div className="space-y-6">{releases.map((release, index) => <article key={release.id} className="glass-panel p-7 sm:p-9"><div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between"><div><div className="flex flex-wrap items-center gap-3"><span className="icon-tile"><FileClock className="h-6 w-6" /></span><h2 className="text-3xl font-black tracking-tight">McOS {release.version}</h2>{index === 0 ? <span className="status-pill">Latest</span> : null}</div><p className="mt-4 flex items-center gap-2 text-muted-foreground"><CalendarDays className="h-4 w-4" />{formatDate(release.released_at)}{release.iso_size_bytes ? ` · ${formatBytes(release.iso_size_bytes)}` : ""}</p></div><Button asChild variant="outline"><Link to="/download"><Download className="h-4 w-4" />Go to download</Link></Button></div><p className="mt-6 whitespace-pre-line text-lg leading-8 text-muted-foreground">{release.notes}</p></article>)}</div>}</div>;
}
