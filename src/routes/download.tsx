import { useEffect, useRef, useState, type MouseEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Cloud, Download, House, KeyRound, MonitorSmartphone, RefreshCw, Usb, X } from "lucide-react";
import { toast } from "sonner";
import { latestReleaseQuery, contentQuery } from "@/lib/queries";
import { pageHead } from "@/lib/head";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/States";
import { ContentBlocks } from "@/components/ContentBlocks";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/CopyButton";
import { useAuth } from "@/components/AuthProvider";
import { claimDownload } from "@/lib/platform.functions";
import { formatBytes, formatDate, formatDateTime, friendlyError } from "@/lib/format";

// McOS Home Setup, matching GET /api/public/app/latest (the app's
// auto-update endpoint). Keep version/url/size/sha256 in sync with it.
const mcosHome = {
  version: "1.3.0",
  setup: {
    url: "https://drive.usercontent.google.com/download?id=1Q437mRjft-xnFrJNNpbXT75Nvn7V19Ng&export=download&confirm=t",
    size: 1814490,
    sha256: "845e3d9895ecc40071636c51ef1d3e941a303705389e94ccbbd1cd5c122ab8d0",
  },
};

const lilMcOs = {
  version: "1.0.1",
  url: "https://drive.usercontent.google.com/download?id=1xDuE1ahm_8EQ1Zu3tB9hURntPIR0mKiS&export=download&confirm=t",
  size: 1_661_272_064,
  sha256: "7bdc8a82dae792a6e90a65faa711d414b4fe4abf5574c660daee78858d4138bb",
};
const lilMcOsSize = `${(lilMcOs.size / 1_000_000_000).toFixed(2)} GB`;

/**
 * Start a file download without leaving getmcos. The download URLs serve
 * `Content-Disposition: attachment`, but Google Drive also sends
 * `Content-Security-Policy: frame-ancestors 'none'`, so a hidden iframe is
 * blocked and nothing downloads. Opening the URL in a new tab instead makes
 * the browser download the file (the attachment tab closes itself) while
 * this tab stays exactly where it is. (The `download` attribute is ignored
 * cross-origin.)
 */
function downloadInPlace(url: string) {
  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export const Route = createFileRoute("/download")({
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(latestReleaseQuery()),
      context.queryClient.ensureQueryData(contentQuery("download")),
    ]);
  },
  head: () =>
    pageHead(
      "Download McOS — Release notes, checksum, and system requirements",
      "Get the current published McOS release, verify its SHA-256 checksum, check old-PC requirements, and sign in for a personal product key.",
    ),
  component: DownloadPage,
});

function DownloadPage() {
  const { data: release } = useSuspenseQuery(latestReleaseQuery());
  const { data: blocks } = useSuspenseQuery(contentQuery("download"));
  const { user, loading } = useAuth();
  const claim = useServerFn(claimDownload);

  // Slide-in download panel: slides in from the right, then away on its own.
  const [notice, setNotice] = useState<{ title: string; detail: string } | null>(null);
  const [noticeVisible, setNoticeVisible] = useState(false);
  const noticeTimers = useRef<number[]>([]);
  const clearNoticeTimers = () => {
    noticeTimers.current.forEach((timer) => window.clearTimeout(timer));
    noticeTimers.current = [];
  };
  const hideNotice = () => {
    clearNoticeTimers();
    setNoticeVisible(false);
    noticeTimers.current.push(window.setTimeout(() => setNotice(null), 450));
  };
  const showNotice = (title: string, detail: string, autoHideMs = 5500) => {
    clearNoticeTimers();
    setNotice({ title, detail });
    // Next frame, so the panel transitions in from off-screen.
    requestAnimationFrame(() => requestAnimationFrame(() => setNoticeVisible(true)));
    if (autoHideMs > 0) {
      noticeTimers.current.push(
        window.setTimeout(() => {
          setNoticeVisible(false);
          noticeTimers.current.push(window.setTimeout(() => setNotice(null), 450));
        }, autoHideMs),
      );
    }
  };
  useEffect(() => clearNoticeTimers, []);

  // The anchor itself (target="_blank") starts the download in a new tab so
  // this page never leaves; the click handler only shows the slide-in panel.
  // Modified clicks keep normal link behavior without the panel.
  const downloadClick =
    (fileLabel: string, sizeBytes?: number | null, sizeLabel?: string) =>
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      showNotice(
        "Download starting",
        `${fileLabel}${sizeBytes ? ` · ${sizeLabel ?? formatBytes(sizeBytes)}` : ""} — staying right here on getmcos.`,
      );
    };
  // The claim flow downloads after an async server call, when popup blockers
  // would stop a fresh window.open. Reserve the tab during the click (a user
  // gesture), then point it at the download URL once the claim succeeds.
  const pendingDownloadTab = useRef<Window | null>(null);

  const claimMutation = useMutation({
    mutationFn: (releaseId: string) => claim({ data: { releaseId } }),
    onSuccess: (data) => {
      if (data.downloadUrl) {
        const tab = pendingDownloadTab.current;
        pendingDownloadTab.current = null;
        if (tab && !tab.closed) {
          tab.location.href = data.downloadUrl;
        } else {
          downloadInPlace(data.downloadUrl);
        }
        showNotice(
          "Download starting",
          `McOS ${data.release.version} ISO${data.release.iso_size_bytes ? ` · ${formatBytes(data.release.iso_size_bytes)}` : ""} — your product key is ready below, and you can stay right here on getmcos.`,
          7000,
        );
      } else {
        pendingDownloadTab.current?.close();
        pendingDownloadTab.current = null;
        showNotice(
          "Your product key is ready",
          "It is shown below — but no ISO is attached to this release yet, so nothing downloaded.",
          8000,
        );
      }
    },
    onError: (cause) => {
      pendingDownloadTab.current?.close();
      pendingDownloadTab.current = null;
      showNotice("Download didn't start", friendlyError(cause), 8000);
      toast.error(friendlyError(cause));
    },
  });
  const claimed = claimMutation.data;

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Download McOS"
        title="A fresh start begins here."
        description="Check the real release details below. If no ISO has been uploaded, McOS says so plainly instead of giving you a broken file."
      />
      {release ? (
        <section className="glass-panel p-7 sm:p-10">
          <p className="eyebrow">Current release · {formatDate(release.released_at)}</p>
          <h2 className="mt-3 text-4xl font-black">McOS {release.version}</h2>
          <p className="mt-5 whitespace-pre-line text-lg leading-8 text-muted-foreground">{release.notes}</p>
          <dl className="mt-7 grid gap-4 sm:grid-cols-2">
            <div className="glass-subtle p-5">
              <dt className="text-sm text-muted-foreground">File size</dt>
              <dd className="mt-1 text-xl font-bold">{formatBytes(release.iso_size_bytes)}</dd>
            </div>
            <div className="glass-subtle p-5">
              <dt className="text-sm text-muted-foreground">SHA-256</dt>
              <dd className="mt-1 break-all font-mono text-sm">{release.iso_sha256 ?? "Not provided yet"}</dd>
              {release.iso_sha256 ? (
                <div className="mt-3">
                  <CopyButton value={release.iso_sha256} label="Copy checksum" />
                </div>
              ) : null}
            </div>
          </dl>

          <div className="mt-7">
            {loading ? (
              <Button disabled size="lg">
                <Download className="h-5 w-5" /> Checking your sign-in…
              </Button>
            ) : user ? (
              <>
                <Button
                  className="gradient-button"
                  size="lg"
                  disabled={claimMutation.isPending}
                  onClick={() => {
                    const tab = window.open("about:blank", "_blank");
                    if (tab) tab.opener = null;
                    pendingDownloadTab.current = tab;
                    showNotice(
                      "Preparing your key and download…",
                      "One moment — your personal product key and ISO link are being readied. The download starts by itself.",
                      0,
                    );
                    claimMutation.mutate(release.id);
                  }}
                >
                  <KeyRound className="h-5 w-5" />
                  {claimMutation.isPending
                    ? "Preparing your key and download…"
                    : claimed
                      ? "Get my key and download link again"
                      : "Get my product key + download McOS"}
                </Button>
                <p className="mt-3 text-muted-foreground">
                  Signed in as {user.email}. Claiming ties this download to your account and gives you a personal
                  product key for activation during setup.
                </p>
              </>
            ) : (
              <>
                <Button asChild className="gradient-button" size="lg">
                  <Link to="/sign-in">
                    <KeyRound className="h-5 w-5" /> Sign in to download McOS
                  </Link>
                </Button>
                <p className="mt-3 text-muted-foreground">
                  The ISO comes with a personal product key tied to your McOS account, so downloading starts with a
                  free sign-in. Release notes, size, and checksum above are public for everyone.
                </p>
              </>
            )}
            {claimMutation.isError ? (
              <p className="form-error mt-3" role="alert">{friendlyError(claimMutation.error)}</p>
            ) : null}
          </div>

          {claimed ? (
            <div className="glass-subtle mt-7 space-y-5 p-6" role="status">
              <div>
                <p className="eyebrow">Your McOS {claimed.release.version} product key</p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <code className="break-all font-mono text-xl font-black tracking-wider">{claimed.key}</code>
                  <CopyButton value={claimed.key} label="Copy key" />
                </div>
                <p className="mt-3 text-muted-foreground">
                  Keep it somewhere safe — you will type it during McOS setup to activate. It is also saved to your
                  account under My Keys.
                </p>
              </div>
              {claimed.downloadUrl ? (
                <div>
                  <Button asChild className="gradient-button" size="lg">
                    <a href={claimed.downloadUrl} target="_blank" rel="noopener noreferrer" onClick={downloadClick(`McOS ${claimed.release.version} ISO`, claimed.release.iso_size_bytes)}>
                      <Download className="h-5 w-5" /> Download McOS {claimed.release.version} ISO
                    </a>
                  </Button>
                  {claimed.downloadExpiresAt ? (
                    <p className="mt-3 text-muted-foreground">
                      This personal download link works until {formatDateTime(claimed.downloadExpiresAt)}. Need it
                      again later? Just claim again — your key stays the same.
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="text-lg text-muted-foreground">
                  Your key is ready, but no ISO file is attached to this release yet. An administrator still needs to
                  upload it — check back soon.
                </p>
              )}
            </div>
          ) : null}

        </section>
      ) : (
        <EmptyState
          title="No McOS release is published yet"
          body="There is no ISO, product key, file size, or checksum to give you yet. An administrator can add the first verified release in the admin area."
        />
      )}
      <section className="glass-panel mt-10 p-7 sm:p-10" aria-labelledby="mcos-home-heading">
        <p className="eyebrow">Your McOS, all in one place</p>
        <h2 id="mcos-home-heading" className="mt-3 flex items-center gap-3 text-4xl font-black">
          <House className="h-9 w-9" aria-hidden="true" /> McOS Home
        </h2>
        <p className="mt-5 text-lg leading-8 text-muted-foreground">
          The all-in-one hub for your McOS account, Cloud Files and devices — with USB Maker built right in.
          Sign in (passkeys supported), see your files and McOS PCs, get notified about new McOS releases, and
          turn a USB stick into a bootable McOS installer, no admin account needed. McOS Home keeps itself up
          to date automatically.
        </p>
        <ul className="mt-5 grid gap-3 text-muted-foreground sm:grid-cols-2">
          <li className="flex items-center gap-3"><KeyRound className="h-5 w-5 shrink-0" aria-hidden="true" /> McOS account with passkey sign-in</li>
          <li className="flex items-center gap-3"><Cloud className="h-5 w-5 shrink-0" aria-hidden="true" /> Cloud Files, upload and download</li>
          <li className="flex items-center gap-3"><MonitorSmartphone className="h-5 w-5 shrink-0" aria-hidden="true" /> Your McOS devices at a glance</li>
          <li className="flex items-center gap-3"><Usb className="h-5 w-5 shrink-0" aria-hidden="true" /> USB Maker + McOS Recovery tools inside</li>
          <li className="flex items-center gap-3"><RefreshCw className="h-5 w-5 shrink-0" aria-hidden="true" /> Auto-updates and new-release notifications</li>
        </ul>
        <p className="mt-5 text-muted-foreground">
          Version {mcosHome.version} · Windows · Download it in your web browser.
        </p>
        <div className="mt-7 grid gap-4 sm:grid-cols-2">
          <div className="glass-subtle p-5">
            <h3 className="text-xl font-bold">McOS Home Setup</h3>
            <p className="mt-2 text-muted-foreground">
              Recommended. Installs McOS Home for your user account, with a Start Menu shortcut — still no admin
              needed. It updates itself, so this is the last installer you need to download.
            </p>
            <dl className="mt-4 space-y-3">
              <div>
                <dt className="text-sm text-muted-foreground">File size</dt>
                <dd className="mt-1 font-bold">{formatBytes(mcosHome.setup.size)}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">SHA-256</dt>
                <dd className="mt-1 break-all font-mono text-sm">{mcosHome.setup.sha256}</dd>
                <div className="mt-3">
                  <CopyButton value={mcosHome.setup.sha256} label="Copy checksum" />
                </div>
              </div>
            </dl>
            <Button asChild className="gradient-button mt-5" size="lg">
              <a href={mcosHome.setup.url} target="_blank" rel="noopener noreferrer" onClick={downloadClick(`McOS Home Setup ${mcosHome.version}`, mcosHome.setup.size)}>
                <Download className="h-5 w-5" /> Download McOS Home
              </a>
            </Button>
          </div>
          <div className="glass-subtle p-5">
            <h3 className="text-xl font-bold">Already have USB Maker?</h3>
            <p className="mt-2 text-muted-foreground">
              You are already covered — USB Maker 1.8 offers the update to McOS Home right inside the app
              ("McOS Home is here"), one click and you are in the hub. Everything USB Maker could do is in
              McOS Home, plus your account, cloud and devices.
            </p>
            <p className="mt-4 text-muted-foreground">
              On an older USB Maker? Download McOS Home Setup here instead — your downloaded McOS ISO cache is
              reused, so there is nothing to re-download.
            </p>
          </div>
        </div>
        <p className="mt-5 text-muted-foreground">
          Windows may warn that the app is unsigned — that is expected for now. Check the SHA-256 above matches your
          download before running it.
        </p>
      </section>
      <section className="glass-panel relative mt-10 overflow-hidden border-primary/30 p-7 sm:p-10" aria-labelledby="lilmcos-heading">
        <div className="absolute inset-x-0 top-0 h-1 bg-primary" aria-hidden="true" />
        <p className="eyebrow text-primary">A separate little line</p>
        <h2 id="lilmcos-heading" className="mt-3 text-4xl font-black">LilMcOS {lilMcOs.version}</h2>
        <p className="mt-5 text-lg leading-8 text-muted-foreground">
          LilMcOS is a separate fork of McOS 2026.12.23.10-linux with its own blue look, aura wallpaper, a
          frame-by-frame video boot screen with its own audio (any key or click skips it), 20 extra preinstalled
          apps and games, and Roblox (Sober) preinstalled in the ISO. First Sober launch still downloads Roblox
          and asks for a Roblox account (choose Automatic).
        </p>
        <p className="mt-5 text-lg leading-8 text-muted-foreground">
          <span className="font-bold text-foreground">A few of the 20 extra apps and games:</span> Dice Roller,
          Focus Timer, Password Maker, Morse Code, Simon, Whack-a-Mole, Flappy Lil, Pixel Art, Habit Tracker,
          Shopping List, Rock Paper Scissors, and more.
        </p>
        <dl className="mt-7 grid gap-4 sm:grid-cols-2">
          <div className="glass-subtle border-primary/25 p-5">
            <dt className="text-sm text-muted-foreground">File size</dt>
            <dd className="mt-1 text-xl font-bold">{lilMcOsSize}</dd>
            <p className="mt-1 text-sm text-muted-foreground">{lilMcOs.size.toLocaleString("en-US")} bytes</p>
          </div>
          <div className="glass-subtle border-primary/25 p-5">
            <dt className="text-sm text-muted-foreground">SHA-256</dt>
            <dd className="mt-1 break-all font-mono text-sm">{lilMcOs.sha256}</dd>
            <div className="mt-3">
              <CopyButton value={lilMcOs.sha256} label="Copy checksum" />
            </div>
          </div>
        </dl>
        <Button asChild className="mt-7 bg-primary text-primary-foreground hover:bg-primary/90" size="lg">
          <a
            href={lilMcOs.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={downloadClick(`LilMcOS ${lilMcOs.version} ISO`, lilMcOs.size, lilMcOsSize)}
          >
            <Download className="h-5 w-5" /> Download LilMcOS {lilMcOs.version} ISO
          </a>
        </Button>
        <p className="glass-subtle mt-7 border-primary/25 p-5 text-lg leading-8 text-muted-foreground">
          LilMcOS is its own line with its own updates — it will not update into regular McOS, and regular McOS
          will not update into LilMcOS.
        </p>
      </section>
      <div className="mt-10">
        <ContentBlocks blocks={blocks} section="requirements" layout="list" />
        <div className="mt-6">
          <ContentBlocks blocks={blocks} section="activation" layout="list" />
        </div>
      </div>
      {!user && !loading ? (
        <Button asChild variant="outline" className="mt-8">
          <Link to="/sign-in">
            <KeyRound className="h-5 w-5" /> Sign in for your McOS account
          </Link>
        </Button>
      ) : null}

      {notice ? (
        <aside
          role="status"
          aria-live="polite"
          className={`glass-panel fixed bottom-4 right-4 top-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col rounded-3xl p-5 transition-all duration-500 ease-[cubic-bezier(.2,.8,.2,1)] sm:bottom-6 sm:right-6 sm:top-6 ${
            noticeVisible ? "translate-x-0 opacity-100" : "pointer-events-none translate-x-[calc(100%+2rem)] opacity-0"
          }`}
        >
          <div className="flex items-start gap-4">
            <span className="gradient-button flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl">
              <Download className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-black">{notice.title}</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{notice.detail}</p>
              <div className="mt-3 h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <div className="gradient-button h-full w-2/3 animate-pulse rounded-full" />
              </div>
            </div>
            <button
              type="button"
              onClick={hideNotice}
              aria-label="Dismiss download panel"
              className="shrink-0 rounded-full p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </aside>
      ) : null}
    </div>
  );
}
