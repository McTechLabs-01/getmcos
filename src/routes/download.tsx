import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Download, KeyRound } from "lucide-react";
import { latestReleaseQuery, contentQuery } from "@/lib/queries";
import { pageHead } from "@/lib/head";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/States";
import { ContentBlocks } from "@/components/ContentBlocks";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/CopyButton";
import { formatBytes, formatDate } from "@/lib/format";

export const Route = createFileRoute("/download")({
  loader: async ({ context }) => { await Promise.all([context.queryClient.ensureQueryData(latestReleaseQuery()), context.queryClient.ensureQueryData(contentQuery("download"))]); },
  head: () => pageHead("Download McOS — Release notes, checksum, and system requirements", "Get the current published McOS release, verify its SHA-256 checksum, check old-PC requirements, and sign in for a personal product key."),
  component: DownloadPage,
});
function DownloadPage() {
  const { data: release } = useSuspenseQuery(latestReleaseQuery());
  const { data: blocks } = useSuspenseQuery(contentQuery("download"));
  return <div className="page-shell"><PageHeader eyebrow="Download McOS" title="A fresh start begins here." description="Check the real release details below. If no ISO has been uploaded, McOS says so plainly instead of giving you a broken file." />{release ? <section className="glass-panel p-7 sm:p-10"><p className="eyebrow">Current release · {formatDate(release.released_at)}</p><h2 className="mt-3 text-4xl font-black">McOS {release.version}</h2><p className="mt-5 whitespace-pre-line text-lg leading-8 text-muted-foreground">{release.notes}</p><dl className="mt-7 grid gap-4 sm:grid-cols-2"><div className="glass-subtle p-5"><dt className="text-sm text-muted-foreground">File size</dt><dd className="mt-1 text-xl font-bold">{formatBytes(release.iso_size_bytes)}</dd></div><div className="glass-subtle p-5"><dt className="text-sm text-muted-foreground">SHA-256</dt><dd className="mt-1 break-all font-mono text-sm">{release.iso_sha256 ?? "Not provided yet"}</dd>{release.iso_sha256 ? <div className="mt-3"><CopyButton value={release.iso_sha256} label="Copy checksum" /></div> : null}</div></dl><div className="mt-7">{release.iso_url ? <Button asChild className="gradient-button" size="lg"><a href={release.iso_url}><Download className="h-5 w-5" />Download published ISO</a></Button> : <Button disabled size="lg"><Download className="h-5 w-5" />ISO not uploaded yet</Button>}<p className="mt-3 text-muted-foreground">{release.iso_url ? "This is the administrator-provided release link. Personal signed-in downloads are not connected yet." : "An administrator still needs to add the real ISO file or external URL."}</p></div></section> : <EmptyState title="No McOS release is published yet" body="There is no ISO, product key, file size, or checksum to give you yet. An administrator can add the first verified release in the admin area." />}<div className="mt-10"><ContentBlocks blocks={blocks} section="requirements" layout="list" /><div className="mt-6"><ContentBlocks blocks={blocks} section="activation" layout="list" /></div></div><Button asChild variant="outline" className="mt-8"><Link to="/sign-in"><KeyRound className="h-5 w-5" />Sign in for your McOS account</Link></Button></div>;
}
