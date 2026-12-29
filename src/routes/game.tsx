import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Download, Gamepad2 } from "lucide-react";
import { pageHead } from "@/lib/head";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";

type GameRelease = {
  version: string; channel: string; notes: string; released_at: string;
  mandatory: boolean; sha256: string | null; size_bytes: number | null;
  downloads: { mcapp: string | null; exe: string | null; deb: string | null };
};

async function fetchGameReleases(): Promise<GameRelease[]> {
  const res = await fetch("/api/public/game/releases");
  if (!res.ok) return [];
  const data = (await res.json()) as { releases?: GameRelease[] };
  return data.releases ?? [];
}

export const Route = createFileRoute("/game")({
  head: () => pageHead(
    "Ribbon City AAA — Patches and downloads",
    "Ribbon City AAA patch notes and downloads for McOS (.mcapp), Windows (.exe) and Linux (.deb), served from the Mc|Tech|Labs game patch line.",
  ),
  component: GamePage,
});

function DownloadButton({ label, url }: { label: string; url: string | null }) {
  if (!url) return <Button variant="outline" disabled>{label} — coming soon</Button>;
  return (
    <Button asChild className="gradient-button">
      <a href={url} target="_blank" rel="noopener noreferrer"><Download className="h-4 w-4" />{label}</a>
    </Button>
  );
}

function GamePage() {
  const { data: releases = [], isLoading } = useQuery({
    queryKey: ["game-releases"],
    queryFn: fetchGameReleases,
  });
  const latest = releases[0];
  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Ribbon City AAA"
        title="Patches, straight from Mc|Tech|Labs."
        description="Our open-world city game updates through its own patch line — separate from McOS updates. The game checks the manifest below on launch."
      />
      {isLoading ? <p className="text-muted-foreground">Checking for patches…</p> : null}
      {!isLoading && !latest ? (
        <div className="glass-panel p-7"><p>No patches published yet.</p></div>
      ) : null}
      {latest ? (
        <article className="glass-panel mb-6 p-7 sm:p-9">
          <div className="flex flex-wrap items-center gap-3">
            <span className="icon-tile"><Gamepad2 className="h-6 w-6" /></span>
            <h2 className="text-3xl font-black tracking-tight">Version {latest.version}</h2>
            <span className="status-pill">Latest · {latest.channel}</span>
            {latest.mandatory ? <span className="status-pill">Mandatory update</span> : null}
          </div>
          <p className="mt-4 flex items-center gap-2 text-muted-foreground">
            <CalendarDays className="h-4 w-4" />{formatDate(latest.released_at)}
          </p>
          <p className="mt-6 whitespace-pre-line text-lg leading-8 text-muted-foreground">{latest.notes}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <DownloadButton label="McOS (.mcapp)" url={latest.downloads.mcapp} />
            <DownloadButton label="Windows (.exe)" url={latest.downloads.exe} />
            <DownloadButton label="Linux (.deb)" url={latest.downloads.deb} />
          </div>
          {latest.sha256 ? <p className="mt-4 break-all text-sm text-muted-foreground">SHA-256: {latest.sha256}</p> : null}
        </article>
      ) : null}
      {releases.length > 1 ? (
        <div className="space-y-4">
          <h3 className="text-xl font-bold">Patch history</h3>
          {releases.slice(1).map((r) => (
            <article key={`${r.version}-${r.channel}`} className="glass-panel p-6">
              <h4 className="font-bold">Version {r.version} · {r.channel}</h4>
              <p className="text-sm text-muted-foreground">{formatDate(r.released_at)}</p>
              <p className="mt-2 whitespace-pre-line text-muted-foreground">{r.notes}</p>
            </article>
          ))}
        </div>
      ) : null}
      <p className="mt-8 break-all text-sm text-muted-foreground">
        Developer manifest: https://getmcos.lovable.app/api/public/game/manifest
      </p>
    </div>
  );
}
