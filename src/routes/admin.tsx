import { useMemo, useRef, useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BarChart3, BookOpenText, Download, FileText, Image as ImageIcon, KeyRound, LifeBuoy,
  Gamepad2, LockKeyhole, Plus, Save, ShieldCheck, Trash2, UploadCloud, Users,
} from "lucide-react";
import * as tus from "tus-js-client";
import { toast } from "sonner";
import { pageHead } from "@/lib/head";
import { RequireAccount } from "@/components/RequireAccount";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, LoadingState } from "@/components/States";
import { CopyButton } from "@/components/CopyButton";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import {
  deleteContentBlock, deleteGameRelease, deleteRelease, deleteWallpaper, getAdminOverview, issueKeyAdmin,
  listGameReleasesAdmin, listWallpapersAdmin, revokeKeyAdmin, saveContentBlock, saveGameRelease, saveRelease, saveWallpaper,
  setSupportStatus, updateUserAdmin,
  type AdminOverview, type GameRelease, type Wallpaper,
} from "@/lib/admin.functions";
import type { ContentBlock, Profile, Release } from "@/lib/types";
import { formatBytes, formatDate, formatDateTime, friendlyError } from "@/lib/format";

export const Route = createFileRoute("/admin")({
  head: () => pageHead("McOS Admin — Content, releases, users, and keys", "Edit the McOS website, publish releases and ISO downloads, manage users and product keys, and answer support messages."),
  component: AdminPage,
});

const TABS = [
  { id: "stats", label: "Stats", icon: BarChart3 },
  { id: "content", label: "Content", icon: FileText },
  { id: "releases", label: "Releases", icon: Download },
  { id: "wallpapers", label: "Wallpapers", icon: ImageIcon },
  { id: "game", label: "Game Patches", icon: Gamepad2 },
  { id: "users", label: "Users", icon: Users },
  { id: "keys", label: "Keys", icon: KeyRound },
  { id: "support", label: "Support", icon: LifeBuoy },
  { id: "api", label: "API docs", icon: BookOpenText },
] as const;
type TabId = (typeof TABS)[number]["id"];

const ICON_NAMES = [
  "BookOpenCheck", "Camera", "CircleHelp", "Cloud", "Copy", "Database", "Download", "EyeOff",
  "FileCheck2", "FilePenLine", "Folder", "FolderLock", "Gauge", "HardDrive", "Heart", "History",
  "KeyRound", "LifeBuoy", "LockKeyhole", "MessageSquareWarning", "MessagesSquare", "MonitorCheck",
  "MonitorDown", "Rainbow", "Settings2", "ShieldCheck", "SlidersHorizontal", "Smile", "Sparkles",
  "Terminal", "Usb", "UserRound", "Waves", "Wrench",
];

function useRefreshAdmin() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
    // Public pages read the same tables, so refresh them too: edits are live
    // the moment they save — no redeploy, no build credits.
    void queryClient.invalidateQueries({ queryKey: ["site-content"] });
    void queryClient.invalidateQueries({ queryKey: ["releases"] });
  };
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="form-label">{label}</span>
      {children}
      {hint ? <span className="mt-1.5 block text-sm text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function AdminPage() {
  return (
    <RequireAccount title="Sign in to the McOS admin area">
      <AdminGate />
    </RequireAccount>
  );
}

function AdminGate() {
  const { isAdmin, profile } = useAuth();
  if (!profile) return <div className="page-shell"><LoadingState label="Loading your account…" /></div>;
  if (!isAdmin) {
    return (
      <div className="page-shell">
        <div className="glass-panel mx-auto max-w-2xl p-8 text-center sm:p-12">
          <LockKeyhole className="mx-auto h-10 w-10 text-muted-foreground" />
          <h1 className="mt-5 text-3xl font-black tracking-tight">This area is for Mc|Tech|Labs admins</h1>
          <p className="mt-3 text-lg leading-8 text-muted-foreground">
            You are signed in as {profile.email}, but that account is not an admin yet. An existing admin (or whoever
            manages the database) grants access by adding the email to the <code>admin_allowlist</code> table — see
            the API docs tab instructions in the project README, or ask Mc|Tech|Labs.
          </p>
        </div>
      </div>
    );
  }
  return <AdminDashboard />;
}

function AdminDashboard() {
  const [tab, setTab] = useState<TabId>("stats");
  const fetchOverview = useServerFn(getAdminOverview);
  const overviewQuery = useQuery({
    queryKey: ["admin-overview"],
    queryFn: async () => (await fetchOverview()) as AdminOverview,
  });
  const overview = overviewQuery.data;

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="McOS Admin"
        title="Run the whole site from here."
        description="Content, releases, ISO downloads, users, product keys, and support — every save writes straight to the database and is live immediately. No redeploy, no build credits."
      />
      <div className="glass-panel mb-8 flex flex-wrap gap-2 p-3" role="tablist" aria-label="Admin sections">
        {TABS.map(({ id, label, icon: Icon }) => (
          <Button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            variant={tab === id ? "default" : "ghost"}
            className={tab === id ? "gradient-button" : ""}
            onClick={() => setTab(id)}
          >
            <Icon className="h-4 w-4" />
            {label}
            {id === "support" && overview && overview.stats.openSupport > 0 ? (
              <span className="status-pill">{overview.stats.openSupport} open</span>
            ) : null}
          </Button>
        ))}
      </div>

      {overviewQuery.isPending ? (
        <LoadingState label="Loading the admin overview…" />
      ) : overviewQuery.isError || !overview ? (
        <EmptyState
          title="The admin overview could not be loaded"
          body={friendlyError(overviewQuery.error)}
          action={<Button className="gradient-button" onClick={() => void overviewQuery.refetch()}>Try again</Button>}
        />
      ) : (
        <>
          {tab === "stats" ? <StatsSection overview={overview} /> : null}
          {tab === "content" ? <ContentSection blocks={overview.contentBlocks} /> : null}
          {tab === "releases" ? <ReleasesSection releases={overview.releases} /> : null}
          {tab === "wallpapers" ? <WallpapersSection /> : null}
          {tab === "game" ? <GamePatchesSection /> : null}
          {tab === "users" ? <UsersSection users={overview.users} /> : null}
          {tab === "keys" ? <KeysSection overview={overview} /> : null}
          {tab === "support" ? <SupportSection overview={overview} /> : null}
          {tab === "api" ? <ApiDocsSection /> : null}
        </>
      )}
    </div>
  );
}

function StatsSection({ overview }: { overview: AdminOverview }) {
  const { stats } = overview;
  const cards = [
    { label: "Downloads claimed", value: stats.downloads },
    { label: "Activations (all time)", value: stats.activations },
    { label: "Active activations", value: stats.activeActivations },
    { label: "Accounts", value: stats.users },
    { label: "Product keys", value: stats.keys },
    { label: "Active keys", value: stats.activeKeys },
    { label: "Open support messages", value: stats.openSupport },
    { label: "Releases published", value: `${stats.publishedReleases} of ${stats.releases}` },
    { label: "Content blocks", value: stats.contentBlocks },
  ];
  return (
    <div className="space-y-8">
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <div key={card.label} className="glass-panel p-6">
            <p className="text-sm font-bold uppercase tracking-wider text-muted-foreground">{card.label}</p>
            <p className="mt-2 text-4xl font-black tracking-tight">{card.value}</p>
          </div>
        ))}
      </section>
      <section className="glass-panel p-7 sm:p-9">
        <h2 className="text-2xl font-black tracking-tight">Recent downloads</h2>
        {overview.recentDownloads.length === 0 ? (
          <p className="mt-3 text-lg text-muted-foreground">Nobody has claimed a download yet. When a signed-in user downloads McOS, it shows up here.</p>
        ) : (
          <ul className="mt-5 divide-y divide-border">
            {overview.recentDownloads.map((download) => (
              <li key={download.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span className="font-semibold">{download.email}</span>
                <span className="text-muted-foreground">
                  McOS {download.version ?? "—"} · {formatDateTime(download.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ContentSection({ blocks }: { blocks: ContentBlock[] }) {
  const [pageFilter, setPageFilter] = useState("all");
  const [adding, setAdding] = useState(false);
  const pages = useMemo(() => [...new Set(blocks.map((block) => block.page))].sort(), [blocks]);
  const visible = pageFilter === "all" ? blocks : blocks.filter((block) => block.page === pageFilter);
  return (
    <div className="space-y-6">
      <section className="glass-panel flex flex-wrap items-end justify-between gap-4 p-6">
        <div className="min-w-56 flex-1">
          <Field label="Show page" hint="Blocks are grouped by page and section, in sort order — exactly how the public site renders them.">
            <select className="form-input" value={pageFilter} onChange={(event) => setPageFilter(event.target.value)}>
              <option value="all">All pages ({blocks.length} blocks)</option>
              {pages.map((page) => (
                <option key={page} value={page}>{page}</option>
              ))}
            </select>
          </Field>
        </div>
        <Button type="button" className="gradient-button" onClick={() => setAdding((value) => !value)}>
          <Plus className="h-4 w-4" /> {adding ? "Close new block" : "Add content block"}
        </Button>
      </section>
      {adding ? (
        <ContentBlockEditor
          block={null}
          defaultPage={pageFilter === "all" ? "home" : pageFilter}
          onDone={() => setAdding(false)}
        />
      ) : null}
      {visible.length === 0 ? (
        <EmptyState title="No content blocks here yet" body="Add the first block above and it will appear on the public page as soon as you save." />
      ) : (
        visible.map((block) => (
          <ContentBlockEditor key={`${block.id}-${block.updated_at ?? ""}`} block={block} />
        ))
      )}
    </div>
  );
}

function ContentBlockEditor({
  block,
  defaultPage = "home",
  onDone,
}: {
  block: ContentBlock | null;
  defaultPage?: string;
  onDone?: () => void;
}) {
  const refresh = useRefreshAdmin();
  const save = useServerFn(saveContentBlock);
  const remove = useServerFn(deleteContentBlock);
  const [form, setForm] = useState({
    page: block?.page ?? defaultPage,
    section: block?.section ?? "hero",
    title: block?.title ?? "",
    body: block?.body ?? "",
    icon: block?.icon ?? "Sparkles",
    sortOrder: String(block?.sort_order ?? 0),
  });
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));

  const saveMutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          id: block?.id ?? null,
          page: form.page,
          section: form.section,
          title: form.title,
          body: form.body,
          icon: form.icon,
          sortOrder: Number.parseInt(form.sortOrder, 10) || 0,
        },
      }),
    onSuccess: () => {
      toast.success(block ? "Content block saved — it is live now." : "Content block added — it is live now.");
      refresh();
      onDone?.();
    },
    onError: (cause) => toast.error(friendlyError(cause)),
  });
  const deleteMutation = useMutation({
    mutationFn: () => remove({ data: { id: block?.id ?? "" } }),
    onSuccess: () => {
      toast.success("Content block deleted.");
      refresh();
    },
    onError: (cause) => toast.error(friendlyError(cause)),
  });

  return (
    <form
      className="glass-panel space-y-5 p-6 sm:p-8"
      onSubmit={(event) => {
        event.preventDefault();
        saveMutation.mutate();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xl font-black tracking-tight">
          {block ? `${block.page} · ${block.section}` : "New content block"}
        </h3>
        {block?.updated_at ? <span className="status-pill">Updated {formatDateTime(block.updated_at)}</span> : null}
      </div>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Page" hint="home, features, security, cloud, download, support…">
          <input className="form-input" value={form.page} onChange={(e) => set({ page: e.target.value })} required maxLength={40} />
        </Field>
        <Field label="Section" hint="hero, requirements, faq, step…">
          <input className="form-input" value={form.section} onChange={(e) => set({ section: e.target.value })} required maxLength={40} />
        </Field>
        <Field label="Icon">
          <select className="form-input" value={form.icon} onChange={(e) => set({ icon: e.target.value })}>
            {ICON_NAMES.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </Field>
        <Field label="Sort order" hint="Lower numbers show first.">
          <input className="form-input" type="number" value={form.sortOrder} onChange={(e) => set({ sortOrder: e.target.value })} />
        </Field>
      </div>
      <Field label="Title">
        <input className="form-input" value={form.title} onChange={(e) => set({ title: e.target.value })} required maxLength={200} />
      </Field>
      <Field label="Body">
        <textarea className="form-input min-h-32" value={form.body} onChange={(e) => set({ body: e.target.value })} maxLength={10000} />
      </Field>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" className="gradient-button" disabled={saveMutation.isPending}>
          <Save className="h-4 w-4" /> {saveMutation.isPending ? "Saving…" : block ? "Save block" : "Add block"}
        </Button>
        {block ? (
          <Button
            type="button"
            variant="outline"
            disabled={deleteMutation.isPending}
            onClick={() => {
              if (window.confirm(`Delete “${block.title}” from ${block.page}/${block.section}? This goes live immediately.`)) {
                deleteMutation.mutate();
              }
            }}
          >
            <Trash2 className="h-4 w-4" /> Delete
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function ReleasesSection({ releases }: { releases: Release[] }) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-6">
      <section className="glass-panel p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-black tracking-tight">Releases &amp; changelog</h2>
            <p className="mt-2 max-w-3xl text-lg leading-8 text-muted-foreground">
              Published releases appear on Download and Changelog the moment you save. Upload the ISO to the{" "}
              <code>mcos-releases</code> storage bucket here, or paste an external ISO URL instead — either way the
              change is a database edit, live with no redeploy.
            </p>
          </div>
          <Button type="button" className="gradient-button" onClick={() => setAdding((value) => !value)}>
            <Plus className="h-4 w-4" /> {adding ? "Close new release" : "Add release"}
          </Button>
        </div>
      </section>
      {adding ? <ReleaseEditor release={null} onDone={() => setAdding(false)} /> : null}
      {releases.length === 0 && !adding ? (
        <EmptyState title="No releases yet" body="Add the first release above, upload its ISO (or paste an external URL), tick Published, and it goes live on the Download page." />
      ) : (
        releases.map((release) => <ReleaseEditor key={release.id} release={release} />)
      )}
    </div>
  );
}

function toDateTimeLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function ReleaseEditor({ release, onDone }: { release: Release | null; onDone?: () => void }) {
  const refresh = useRefreshAdmin();
  const save = useServerFn(saveRelease);
  const remove = useServerFn(deleteRelease);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({
    version: release?.version ?? "",
    notes: release?.notes ?? "",
    isoUrl: release?.iso_url ?? "",
    isoSha256: release?.iso_sha256 ?? "",
    isoSizeBytes: release?.iso_size_bytes != null ? String(release.iso_size_bytes) : "",
    usbUrl: release?.usb_url ?? "",
    isoStoragePath: release?.iso_storage_path ?? "",
    isPublished: release?.is_published ?? false,
    releasedAt: release ? toDateTimeLocal(release.released_at) : toDateTimeLocal(new Date().toISOString()),
  });
  const [upload, setUpload] = useState<{ name: string; uploaded: number; total: number } | null>(null);
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));

  const saveMutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          id: release?.id ?? null,
          version: form.version,
          notes: form.notes,
          isoUrl: form.isoUrl || null,
          isoSha256: form.isoSha256 || null,
          isoSizeBytes: form.isoSizeBytes ? Number.parseInt(form.isoSizeBytes, 10) : null,
          usbUrl: form.usbUrl || null,
          isoStoragePath: form.isoStoragePath || null,
          isPublished: form.isPublished,
          releasedAt: new Date(form.releasedAt).toISOString(),
        },
      }),
    onSuccess: () => {
      toast.success(form.isPublished ? "Release saved and published — it is live now." : "Release saved as unpublished.");
      refresh();
      onDone?.();
    },
    onError: (cause) => toast.error(friendlyError(cause)),
  });
  const deleteMutation = useMutation({
    mutationFn: () => remove({ data: { id: release?.id ?? "" } }),
    onSuccess: () => {
      toast.success("Release deleted.");
      refresh();
    },
    onError: (cause) => toast.error(friendlyError(cause)),
  });

  async function uploadIso(file: File) {
    if (!form.version.trim()) {
      toast.error("Enter the version first — the ISO is stored under it.");
      return;
    }
    const supabaseUrl = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!supabaseUrl || !accessToken) {
      toast.error("Your sign-in session could not be read for the upload. Sign in again, or paste an external ISO URL instead.");
      return;
    }
    const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, "-");
    const objectName = `${form.version.trim().replace(/[^A-Za-z0-9._-]+/g, "-")}/${safeName}`;
    setUpload({ name: file.name, uploaded: 0, total: file.size });
    // Resumable (TUS) upload: a ~1-2 GB ISO survives a dropped connection and
    // reports real progress instead of blocking on one giant request.
    const uploadTask = new tus.Upload(file, {
      endpoint: `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/upload/resumable`,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      chunkSize: 6 * 1024 * 1024,
      headers: {
        authorization: `Bearer ${accessToken}`,
        "x-upsert": "true",
      },
      metadata: {
        bucketName: "mcos-releases",
        objectName,
        contentType: file.type || "application/octet-stream",
        cacheControl: "3600",
      },
      onError: (error) => {
        setUpload(null);
        toast.error(`ISO upload failed: ${error.message}. You can retry, or paste an external ISO URL instead.`);
      },
      onProgress: (uploaded, total) => setUpload({ name: file.name, uploaded, total }),
      onSuccess: () => {
        setUpload(null);
        set({
          isoStoragePath: objectName,
          isoSizeBytes: String(file.size),
          isoUrl: "",
        });
        toast.success("ISO uploaded to mcos-releases. Paste its SHA-256, then save the release to make it downloadable.");
      },
    });
    const previous = await uploadTask.findPreviousUploads();
    if (previous.length && previous[0]) uploadTask.resumeFromPreviousUpload(previous[0]);
    uploadTask.start();
  }

  const uploadPercent = upload && upload.total > 0 ? Math.round((upload.uploaded / upload.total) * 100) : 0;

  return (
    <form
      className="glass-panel space-y-5 p-6 sm:p-8"
      onSubmit={(event) => {
        event.preventDefault();
        saveMutation.mutate();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xl font-black tracking-tight">
          {release ? `McOS ${release.version}` : "New release"}
        </h3>
        <span className="status-pill">{form.isPublished ? "Published" : "Unpublished"}</span>
      </div>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Version">
          <input className="form-input" value={form.version} onChange={(e) => set({ version: e.target.value })} required maxLength={40} placeholder="1.16.0" />
        </Field>
        <Field label="Release date">
          <input className="form-input" type="datetime-local" value={form.releasedAt} onChange={(e) => set({ releasedAt: e.target.value })} required />
        </Field>
        <Field label="Published">
          <label className="flex min-h-12 items-center gap-3 text-lg font-semibold">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={form.isPublished}
              onChange={(e) => set({ isPublished: e.target.checked })}
            />
            Show on Download &amp; Changelog
          </label>
        </Field>
      </div>
      <Field label="Release notes (changelog)">
        <textarea className="form-input min-h-32" value={form.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={10000} placeholder="What changed, in plain language…" />
      </Field>

      <div className="glass-subtle space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-lg font-bold">ISO file</p>
            <p className="text-muted-foreground">
              {form.isoStoragePath
                ? `Stored at mcos-releases/${form.isoStoragePath}`
                : "No ISO uploaded to storage yet. Upload one (resumable, with progress — keep this tab open), or use an external URL below."}
            </p>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".iso,application/octet-stream"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void uploadIso(file);
            }}
          />
          <Button type="button" variant="outline" disabled={upload !== null} onClick={() => fileInputRef.current?.click()}>
            <UploadCloud className="h-4 w-4" /> {upload ? "Uploading…" : form.isoStoragePath ? "Replace ISO" : "Upload ISO"}
          </Button>
        </div>
        {upload ? (
          <div role="status" aria-live="polite">
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${uploadPercent}%` }} />
            </div>
            <p className="mt-2 text-muted-foreground">
              Uploading {upload.name}: {uploadPercent}% ({formatBytes(upload.uploaded)} of {formatBytes(upload.total)}).
              The upload is resumable — if the connection drops it picks up where it left off, but keep this tab open until it finishes.
            </p>
          </div>
        ) : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Storage path" hint="Set automatically by the upload above.">
            <input className="form-input" value={form.isoStoragePath} onChange={(e) => set({ isoStoragePath: e.target.value })} maxLength={500} placeholder="1.16.0/McOS-1.16.0.iso" />
          </Field>
          <Field label="External ISO URL" hint="Fallback if the ISO is hosted elsewhere. Uploading clears this.">
            <input className="form-input" type="url" value={form.isoUrl} onChange={(e) => set({ isoUrl: e.target.value })} placeholder="https://…" />
          </Field>
          <Field label="SHA-256 checksum" hint="64 hex characters, from the build. Shown publicly so anyone can verify.">
            <input className="form-input font-mono text-sm" value={form.isoSha256} onChange={(e) => set({ isoSha256: e.target.value })} maxLength={64} placeholder="a117c37f…" />
          </Field>
          <Field label="ISO size (bytes)" hint={form.isoSizeBytes ? `= ${formatBytes(Number.parseInt(form.isoSizeBytes, 10))}. Set automatically by upload.` : "Set automatically by upload."}>
            <input className="form-input" type="number" min="0" value={form.isoSizeBytes} onChange={(e) => set({ isoSizeBytes: e.target.value })} />
          </Field>
          <Field label="USB Maker URL" hint="Optional download link for the USB Maker tool.">
            <input className="form-input" type="url" value={form.usbUrl} onChange={(e) => set({ usbUrl: e.target.value })} placeholder="https://…" />
          </Field>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" className="gradient-button" disabled={saveMutation.isPending || upload !== null}>
          <Save className="h-4 w-4" /> {saveMutation.isPending ? "Saving…" : release ? "Save release" : "Add release"}
        </Button>
        {release ? (
          <Button
            type="button"
            variant="outline"
            disabled={deleteMutation.isPending}
            onClick={() => {
              if (window.confirm(`Delete McOS ${release.version}? Unpublishing is safer if anyone has downloaded it.`)) {
                deleteMutation.mutate();
              }
            }}
          >
            <Trash2 className="h-4 w-4" /> Delete
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function GamePatchesSection() {
  const queryClient = useQueryClient();
  const fetchReleases = useServerFn(listGameReleasesAdmin);
  const q = useQuery({ queryKey: ["admin-game-releases"], queryFn: async () => (await fetchReleases()) as { releases: GameRelease[] } });
  const [adding, setAdding] = useState(false);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["admin-game-releases"] });
  const releases = q.data?.releases ?? [];
  return (
    <div className="space-y-6">
      <section className="glass-panel p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-black tracking-tight">Ribbon City AAA patches</h2>
            <p className="mt-2 max-w-3xl text-lg leading-8 text-muted-foreground">
              Published patches are live immediately at <code>GET /api/public/game/manifest</code> and on
              the <code>/game</code> page. Host .mcapp/.exe/.deb files anywhere with a direct link
              (Drive anyone-with-link works) and paste URLs here. Separate from McOS updates.
            </p>
          </div>
          <Button type="button" className="gradient-button" onClick={() => setAdding((v) => !v)}>
            <Plus className="h-4 w-4" /> {adding ? "Close new patch" : "Publish patch"}
          </Button>
        </div>
      </section>
      {adding ? <GameReleaseEditor release={null} onChanged={refresh} onDone={() => setAdding(false)} /> : null}
      {q.isPending ? <LoadingState label="Loading game patches…" />
        : q.isError ? <EmptyState title="Game patches could not be loaded" body={friendlyError(q.error)} action={<Button className="gradient-button" onClick={() => void q.refetch()}>Try again</Button>} />
        : releases.map((r) => <GameReleaseEditor key={r.id} release={r} onChanged={refresh} />)}
    </div>
  );
}

function GameReleaseEditor({ release, onChanged, onDone }: { release: GameRelease | null; onChanged: () => void; onDone?: () => void }) {
  const save = useServerFn(saveGameRelease);
  const remove = useServerFn(deleteGameRelease);
  const [form, setForm] = useState({
    version: release?.version ?? "", channel: (release?.channel ?? "stable") as "stable" | "preview",
    notes: release?.notes ?? "", mcappUrl: release?.mcapp_url ?? "", exeUrl: release?.exe_url ?? "",
    debUrl: release?.deb_url ?? "", sha256: release?.sha256 ?? "",
    sizeBytes: release?.size_bytes != null ? String(release.size_bytes) : "",
    mandatory: release?.mandatory ?? false, isPublished: release?.is_published ?? true,
  });
  const set = (patch: Partial<typeof form>) => setForm((c) => ({ ...c, ...patch }));
  const saveMutation = useMutation({
    mutationFn: () => save({ data: {
      id: release?.id ?? null, version: form.version, channel: form.channel, notes: form.notes,
      mcappUrl: form.mcappUrl || null, exeUrl: form.exeUrl || null, debUrl: form.debUrl || null,
      sha256: form.sha256 || null, sizeBytes: form.sizeBytes ? Number(form.sizeBytes) : null,
      mandatory: form.mandatory, isPublished: form.isPublished,
    } }),
    onSuccess: () => { toast.success("Patch saved — the game manifest is live now."); onChanged(); onDone?.(); },
    onError: (cause) => toast.error(friendlyError(cause)),
  });
  const deleteMutation = useMutation({
    mutationFn: () => remove({ data: { id: release?.id ?? "" } }),
    onSuccess: () => { toast.success("Patch removed."); onChanged(); },
    onError: (cause) => toast.error(friendlyError(cause)),
  });
  return (
    <form className="glass-panel space-y-5 p-6 sm:p-8" onSubmit={(e) => { e.preventDefault(); saveMutation.mutate(); }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xl font-black tracking-tight">{release ? `Version ${release.version}` : "New patch"}</h3>
        <span className="status-pill">{form.isPublished ? "Published" : "Unpublished"}</span>
      </div>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Version"><input className="form-input" value={form.version} onChange={(e) => set({ version: e.target.value })} required maxLength={80} placeholder="0.2.0" /></Field>
        <Field label="Channel">
          <select className="form-input" value={form.channel} onChange={(e) => set({ channel: e.target.value as "stable" | "preview" })}>
            <option value="stable">Stable</option><option value="preview">Preview</option>
          </select>
        </Field>
        <Field label="Size (bytes)"><input className="form-input" type="number" min="0" value={form.sizeBytes} onChange={(e) => set({ sizeBytes: e.target.value })} /></Field>
      </div>
      <Field label="Patch notes"><textarea className="form-input min-h-32" value={form.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={8000} placeholder="What changed in this patch…" /></Field>
      <div className="grid gap-5 lg:grid-cols-3">
        <Field label="McOS .mcapp URL"><input className="form-input" type="url" value={form.mcappUrl} onChange={(e) => set({ mcappUrl: e.target.value })} placeholder="https://…" /></Field>
        <Field label="Windows .exe URL"><input className="form-input" type="url" value={form.exeUrl} onChange={(e) => set({ exeUrl: e.target.value })} placeholder="https://…" /></Field>
        <Field label="Linux .deb URL"><input className="form-input" type="url" value={form.debUrl} onChange={(e) => set({ debUrl: e.target.value })} placeholder="https://…" /></Field>
      </div>
      <Field label="SHA-256"><input className="form-input font-mono text-sm" value={form.sha256} onChange={(e) => set({ sha256: e.target.value })} maxLength={128} placeholder="abc123…" /></Field>
      <div className="flex flex-wrap gap-6">
        <label className="flex min-h-12 items-center gap-3 text-lg font-semibold">
          <input type="checkbox" className="h-5 w-5" checked={form.isPublished} onChange={(e) => set({ isPublished: e.target.checked })} /> Published
        </label>
        <label className="flex min-h-12 items-center gap-3 text-lg font-semibold">
          <input type="checkbox" className="h-5 w-5" checked={form.mandatory} onChange={(e) => set({ mandatory: e.target.checked })} /> Mandatory update
        </label>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" className="gradient-button" disabled={saveMutation.isPending}><Save className="h-4 w-4" /> Save patch</Button>
        {release ? <Button type="button" variant="outline" onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending}><Trash2 className="h-4 w-4" /> Delete</Button> : null}
      </div>
    </form>
  );
}

function WallpapersSection() {
  const queryClient = useQueryClient();
  const fetchWallpapers = useServerFn(listWallpapersAdmin);
  const wallpapersQuery = useQuery({
    queryKey: ["admin-wallpapers"],
    queryFn: async () => (await fetchWallpapers()) as { wallpapers: Wallpaper[] },
  });
  const [adding, setAdding] = useState(false);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["admin-wallpapers"] });
  const wallpapers = wallpapersQuery.data?.wallpapers ?? [];

  return (
    <div className="space-y-6">
      <section className="glass-panel p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-black tracking-tight">Wallpapers for McOS Live</h2>
            <p className="mt-2 max-w-3xl text-lg leading-8 text-muted-foreground">
              Published wallpapers appear in the McOS Live catalog (
              <code>GET /api/public/wallpapers</code>) the moment you save, newest first. Host the file
              anywhere with a direct download link (the winter pack lives in the Google Drive folder
              “McOS Wallpapers”, anyone-with-link) and paste its URL here.
            </p>
          </div>
          <Button type="button" className="gradient-button" onClick={() => setAdding((value) => !value)}>
            <Plus className="h-4 w-4" /> {adding ? "Close new wallpaper" : "Add wallpaper"}
          </Button>
        </div>
      </section>
      {adding ? (
        <WallpaperEditor
          wallpaper={null}
          onChanged={refresh}
          onDone={() => setAdding(false)}
        />
      ) : null}
      {wallpapersQuery.isPending ? (
        <LoadingState label="Loading the wallpaper catalog…" />
      ) : wallpapersQuery.isError ? (
        <EmptyState
          title="The wallpaper catalog could not be loaded"
          body={friendlyError(wallpapersQuery.error)}
          action={<Button className="gradient-button" onClick={() => void wallpapersQuery.refetch()}>Try again</Button>}
        />
      ) : wallpapers.length === 0 && !adding ? (
        <EmptyState title="No wallpapers yet" body="Add the first wallpaper above, paste its hosted URL, tick Published, and it appears in McOS Live." />
      ) : (
        wallpapers.map((wallpaper) => (
          <WallpaperEditor key={wallpaper.id} wallpaper={wallpaper} onChanged={refresh} />
        ))
      )}
    </div>
  );
}

function WallpaperEditor({
  wallpaper,
  onChanged,
  onDone,
}: {
  wallpaper: Wallpaper | null;
  onChanged: () => void;
  onDone?: () => void;
}) {
  const save = useServerFn(saveWallpaper);
  const remove = useServerFn(deleteWallpaper);
  const [form, setForm] = useState({
    name: wallpaper?.name ?? "",
    type: wallpaper?.type ?? ("video" as Wallpaper["type"]),
    url: wallpaper?.url ?? "",
    thumbUrl: wallpaper?.thumb_url ?? "",
    season: wallpaper?.season ?? "",
    isPublished: wallpaper?.is_published ?? true,
  });
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));

  const saveMutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          id: wallpaper?.id ?? null,
          name: form.name,
          type: form.type,
          url: form.url,
          thumbUrl: form.thumbUrl || null,
          season: (form.season || null) as Wallpaper["season"],
          isPublished: form.isPublished,
        },
      }),
    onSuccess: () => {
      toast.success(wallpaper ? "Wallpaper saved — the catalog is live now." : "Wallpaper added — it is in the catalog now.");
      onChanged();
      onDone?.();
    },
    onError: (cause) => toast.error(friendlyError(cause)),
  });
  const deleteMutation = useMutation({
    mutationFn: () => remove({ data: { id: wallpaper?.id ?? "" } }),
    onSuccess: () => {
      toast.success("Wallpaper removed from the catalog.");
      onChanged();
    },
    onError: (cause) => toast.error(friendlyError(cause)),
  });

  return (
    <form
      className="glass-panel space-y-5 p-6 sm:p-8"
      onSubmit={(event) => {
        event.preventDefault();
        saveMutation.mutate();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xl font-black tracking-tight">{wallpaper ? wallpaper.name : "New wallpaper"}</h3>
        <span className="status-pill">{form.isPublished ? "Published" : "Unpublished"}</span>
      </div>
      {form.thumbUrl ? (
        <img src={form.thumbUrl} alt="" className="aspect-video w-full max-w-sm rounded-xl object-cover" loading="lazy" />
      ) : null}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Name">
          <input className="form-input" value={form.name} onChange={(e) => set({ name: e.target.value })} required maxLength={160} placeholder="Santa Hat Snowfall (Live)" />
        </Field>
        <Field label="Type">
          <select
            className="form-input"
            value={form.type}
            onChange={(e) => set({ type: e.target.value as Wallpaper["type"] })}
          >
            <option value="video">Video (live MP4)</option>
            <option value="image">Image</option>
            <option value="gif">GIF</option>
          </select>
        </Field>
        <Field label="Season" hint="Groups the wallpaper in McOS Live.">
          <select
            className="form-input"
            value={form.season}
            onChange={(e) => set({ season: e.target.value })}
          >
            <option value="">No season</option>
            <option value="winter">Winter</option>
            <option value="christmas">Christmas</option>
            <option value="newyear">New Year</option>
            <option value="spring">Spring</option>
            <option value="summer">Summer</option>
            <option value="fall">Fall</option>
            <option value="halloween">Halloween</option>
            <option value="valentine">Valentine&apos;s</option>
          </select>
        </Field>
        <Field label="Published">
          <label className="flex min-h-12 items-center gap-3 text-lg font-semibold">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={form.isPublished}
              onChange={(e) => set({ isPublished: e.target.checked })}
            />
            Show in McOS Live
          </label>
        </Field>
      </div>
      <Field label="File URL" hint="Direct download link to the MP4 / image / GIF (Google Drive anyone-with-link works).">
        <input className="form-input" type="url" value={form.url} onChange={(e) => set({ url: e.target.value })} required placeholder="https://…" />
      </Field>
      <Field label="Thumbnail URL" hint="Small preview image shown in the catalog grid. Optional but recommended.">
        <input className="form-input" type="url" value={form.thumbUrl} onChange={(e) => set({ thumbUrl: e.target.value })} placeholder="https://…" />
      </Field>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" className="gradient-button" disabled={saveMutation.isPending}>
          <Save className="h-4 w-4" /> {saveMutation.isPending ? "Saving…" : wallpaper ? "Save wallpaper" : "Add wallpaper"}
        </Button>
        {wallpaper ? (
          <Button
            type="button"
            variant="outline"
            disabled={deleteMutation.isPending}
            onClick={() => {
              if (window.confirm(`Remove “${wallpaper.name}” from the McOS Live catalog? This goes live immediately.`)) {
                deleteMutation.mutate();
              }
            }}
          >
            <Trash2 className="h-4 w-4" /> Delete
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function UsersSection({ users }: { users: Profile[] }) {
  const [search, setSearch] = useState("");
  const visible = users.filter(
    (user) =>
      user.email.toLowerCase().includes(search.toLowerCase()) ||
      user.display_name.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <div className="space-y-6">
      <section className="glass-panel p-6">
        <Field label="Search users" hint={`${users.length} most recent accounts. Adjust cloud quota, plan, or disable an account — changes apply immediately.`}>
          <input className="form-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or email…" />
        </Field>
      </section>
      {visible.length === 0 ? (
        <EmptyState title="No users match" body="Try a different search, or wait for the first sign-ups to appear here." />
      ) : (
        visible.map((user) => <UserEditor key={user.id} user={user} />)
      )}
    </div>
  );
}

function UserEditor({ user }: { user: Profile }) {
  const refresh = useRefreshAdmin();
  const update = useServerFn(updateUserAdmin);
  const [form, setForm] = useState({
    quotaGB: String(Math.round((user.storage_quota_bytes / 1024 ** 3) * 100) / 100),
    plan: user.plan,
    disabled: Boolean(user.disabled_at),
  });
  const mutation = useMutation({
    mutationFn: () =>
      update({
        data: {
          userId: user.id,
          quotaGB: Number.parseFloat(form.quotaGB) || 0,
          plan: form.plan,
          disabled: form.disabled,
        },
      }),
    onSuccess: () => {
      toast.success(`Saved ${user.email}.`);
      refresh();
    },
    onError: (cause) => toast.error(friendlyError(cause)),
  });
  return (
    <form
      className="glass-panel space-y-5 p-6 sm:p-8"
      onSubmit={(event) => {
        event.preventDefault();
        mutation.mutate();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-black tracking-tight">{user.display_name}</h3>
          <p className="text-muted-foreground">
            {user.email} · joined {formatDate(user.created_at)} · currently {formatBytes(user.storage_quota_bytes)}
          </p>
        </div>
        <span className="status-pill">{user.disabled_at ? "Disabled" : user.plan}</span>
      </div>
      <div className="grid gap-5 sm:grid-cols-3">
        <Field label="Cloud quota (GB)">
          <input
            className="form-input"
            type="number"
            min="0"
            step="0.5"
            value={form.quotaGB}
            onChange={(e) => setForm({ ...form, quotaGB: e.target.value })}
          />
        </Field>
        <Field label="Plan">
          <input
            className="form-input"
            value={form.plan}
            onChange={(e) => setForm({ ...form, plan: e.target.value })}
            maxLength={40}
            list="mcos-plans"
          />
          <datalist id="mcos-plans">
            <option value="Free" />
            <option value="Plus" />
            <option value="Pro" />
          </datalist>
        </Field>
        <Field label="Account disabled">
          <label className="flex min-h-12 items-center gap-3 text-lg font-semibold">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={form.disabled}
              onChange={(e) => setForm({ ...form, disabled: e.target.checked })}
            />
            Block sign-in
          </label>
        </Field>
      </div>
      <Button type="submit" className="gradient-button" disabled={mutation.isPending}>
        <Save className="h-4 w-4" /> {mutation.isPending ? "Saving…" : "Save user"}
      </Button>
    </form>
  );
}

function KeysSection({ overview }: { overview: AdminOverview }) {
  const refresh = useRefreshAdmin();
  const issue = useServerFn(issueKeyAdmin);
  const revoke = useServerFn(revokeKeyAdmin);
  const [email, setEmail] = useState("");
  const [deviceLimit, setDeviceLimit] = useState("3");
  const [issuedKey, setIssuedKey] = useState<{ key: string; email: string } | null>(null);
  const [search, setSearch] = useState("");

  const issueMutation = useMutation({
    mutationFn: () => issue({ data: { email, deviceLimit: Number.parseInt(deviceLimit, 10) || 3 } }),
    onSuccess: (result) => {
      setIssuedKey({ key: result.key, email: result.email });
      setEmail("");
      toast.success(`Key issued for ${result.email}.`);
      refresh();
    },
    onError: (cause) => toast.error(friendlyError(cause)),
  });
  const revokeMutation = useMutation({
    mutationFn: (id: string) => revoke({ data: { id } }),
    onSuccess: () => {
      toast.success("Key revoked. Its PCs fall back to unactivated on next validation.");
      refresh();
    },
    onError: (cause) => toast.error(friendlyError(cause)),
  });

  const visible = overview.keys.filter((key) =>
    (key.email ?? "").toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-6">
      <form
        className="glass-panel space-y-5 p-6 sm:p-8"
        onSubmit={(event) => {
          event.preventDefault();
          setIssuedKey(null);
          issueMutation.mutate();
        }}
      >
        <div>
          <h2 className="text-2xl font-black tracking-tight">Issue a product key</h2>
          <p className="mt-2 text-lg leading-8 text-muted-foreground">
            The account must already exist. The full key is shown once, right here — copy it before leaving this tab.
            After that, lists only ever show the last group, and the owner can re-read their key in their own account.
          </p>
        </div>
        <div className="grid gap-5 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
          <Field label="Account email">
            <input className="form-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="person@example.com" />
          </Field>
          <Field label="Device limit">
            <input className="form-input" type="number" min="1" max="100" value={deviceLimit} onChange={(e) => setDeviceLimit(e.target.value)} />
          </Field>
          <Button type="submit" className="gradient-button" disabled={issueMutation.isPending}>
            <KeyRound className="h-4 w-4" /> {issueMutation.isPending ? "Issuing…" : "Issue key"}
          </Button>
        </div>
        {issuedKey ? (
          <div className="glass-subtle p-5" role="status">
            <p className="font-bold">New key for {issuedKey.email} — shown once:</p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <code className="break-all font-mono text-lg font-bold tracking-wider">{issuedKey.key}</code>
              <CopyButton value={issuedKey.key} label="Copy key" />
            </div>
          </div>
        ) : null}
      </form>

      <section className="glass-panel p-6">
        <Field label="Search keys by owner email" hint={`${overview.keys.length} most recent keys. Full keys are never listed — only the last group.`}>
          <input className="form-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="person@example.com" />
        </Field>
      </section>

      {visible.length === 0 ? (
        <EmptyState title="No keys match" body="Keys appear here when someone claims a download or you issue one above." />
      ) : (
        <section className="glass-panel overflow-x-auto p-2 sm:p-4">
          <table className="table-shell min-w-[44rem]">
            <thead>
              <tr>
                <th>Key</th>
                <th>Owner</th>
                <th>Status</th>
                <th>Devices</th>
                <th>Release</th>
                <th>Created</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {visible.map((key) => (
                <tr key={key.id}>
                  <td className="font-mono font-bold">••••-••••-••••-••••-{key.last_group}</td>
                  <td>{key.email}</td>
                  <td><span className="status-pill">{key.status}</span></td>
                  <td>{key.device_limit}</td>
                  <td>{key.version ? `McOS ${key.version}` : "—"}</td>
                  <td>{formatDate(key.created_at)}</td>
                  <td>
                    {key.status === "active" ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={revokeMutation.isPending}
                        onClick={() => {
                          if (window.confirm(`Revoke the key ending ${key.last_group} for ${key.email}? Its activations end too.`)) {
                            revokeMutation.mutate(key.id);
                          }
                        }}
                      >
                        Revoke
                      </Button>
                    ) : (
                      <span className="text-muted-foreground">{key.revoked_at ? formatDate(key.revoked_at) : ""}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function SupportSection({ overview }: { overview: AdminOverview }) {
  const refresh = useRefreshAdmin();
  const setStatus = useServerFn(setSupportStatus);
  const mutation = useMutation({
    mutationFn: (input: { id: string; status: "new" | "open" | "in_progress" | "resolved" | "closed" }) =>
      setStatus({ data: input }),
    onSuccess: () => {
      toast.success("Support status updated.");
      refresh();
    },
    onError: (cause) => toast.error(friendlyError(cause)),
  });
  if (overview.supportMessages.length === 0) {
    return <EmptyState title="No support messages yet" body="Messages from the Support page land here for an admin to read and answer by email." />;
  }
  return (
    <div className="space-y-6">
      {overview.supportMessages.map((message) => (
        <article key={message.id} className="glass-panel space-y-4 p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-xl font-black tracking-tight">{message.name}</h3>
              <p className="text-muted-foreground">
                <a className="underline" href={`mailto:${message.email}`}>{message.email}</a>
                {" · "}{formatDateTime(message.created_at)}
              </p>
            </div>
            <span className="status-pill">{message.status.replace("_", " ")}</span>
          </div>
          <p className="whitespace-pre-line text-lg leading-8">{message.message}</p>
          <div className="max-w-xs">
            <Field label="Status">
              <select
                className="form-input"
                value={["new", "open", "in_progress", "resolved", "closed"].includes(message.status) ? message.status : "new"}
                disabled={mutation.isPending}
                onChange={(event) =>
                  mutation.mutate({
                    id: message.id,
                    status: event.target.value as "new" | "open" | "in_progress" | "resolved" | "closed",
                  })
                }
              >
                <option value="new">New</option>
                <option value="open">Open</option>
                <option value="in_progress">In progress</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>
            </Field>
          </div>
        </article>
      ))}
    </div>
  );
}

const API_ENDPOINTS: Array<{ method: string; path: string; auth: string; purpose: string }> = [
  { method: "POST", path: "/api/public/auth/signup", auth: "Public", purpose: "{email, password, display_name} → {token, user}" },
  { method: "POST", path: "/api/public/auth/login", auth: "Public", purpose: "{email, password} → {token, user}" },
  { method: "POST", path: "/api/public/auth/logout", auth: "Bearer token", purpose: "Ends the current session token." },
  { method: "GET", path: "/api/public/me", auth: "Bearer token", purpose: "Profile, plan, storage quota and used bytes." },
  { method: "POST", path: "/api/public/devices/register", auth: "Bearer token", purpose: "{device_name, model, mcos_version, fingerprint} → {device_id}" },
  { method: "POST", path: "/api/public/devices/heartbeat", auth: "Bearer token", purpose: "{device_id, mcos_version} — keeps last-seen and version current." },
  { method: "GET", path: "/api/public/devices", auth: "Bearer token", purpose: "Devices registered to the account." },
  { method: "POST", path: "/api/public/activate", auth: "Bearer token", purpose: "{product_key, device_id, fingerprint} → {activated, token, features}, or a clear error (invalid / revoked / device limit)." },
  { method: "POST", path: "/api/public/activate/validate", auth: "Bearer token", purpose: "{token, device_id} → {valid, features}. McOS re-checks periodically." },
  { method: "POST", path: "/api/public/cloud/upload", auth: "Bearer token", purpose: "Signed-URL flow for a cloud file {path} → file record. Counts against quota." },
  { method: "GET", path: "/api/public/cloud/list?path=…", auth: "Bearer token", purpose: "Files and folders with sizes and modified times." },
  { method: "GET", path: "/api/public/cloud/download?path=…", auth: "Bearer token", purpose: "Signed download URL for one cloud file." },
  { method: "DELETE", path: "/api/public/cloud/file", auth: "Bearer token", purpose: "{path} — deletes one cloud file and frees its quota." },
  { method: "POST", path: "/api/public/cloud/settings-backup", auth: "Bearer token", purpose: "{device_id, blob} — settings/personalization backup for a device." },
  { method: "GET", path: "/api/public/cloud/settings-backup?device_id=…", auth: "Bearer token", purpose: "Latest settings backup, for restore on a new PC." },
  { method: "GET", path: "/api/public/release/latest", auth: "Public", purpose: "{version, notes, iso_url, iso_sha256, iso_size_bytes} — how McOS and USB Maker find the current release." },
  { method: "GET", path: "/api/public/wallpapers", auth: "Public", purpose: "{wallpapers: [{id, name, type, url, thumb_url, season, created_at}]} — the McOS Live catalog, published rows newest first; season groups by winter/christmas/newyear/spring/summer/fall/halloween/valentine (null when untagged). Manage it in the Wallpapers tab." },
];

function ApiDocsSection() {
  return (
    <div className="space-y-6">
      <section className="glass-panel p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="icon-tile"><ShieldCheck className="h-6 w-6" /></span>
          <h2 className="text-2xl font-black tracking-tight">Granting admin access</h2>
        </div>
        <p className="mt-4 text-lg leading-8 text-muted-foreground">
          Admins are an allowlist, not a signup option. Whoever manages the database adds the person's account email
          to <code>admin_allowlist</code>; from their next sign-in they get this Admin area, and every admin action is
          re-checked on the server. To remove an admin, delete their row.
        </p>
        <pre className="code-block mt-5">{`insert into public.admin_allowlist (email)
values ('person@example.com')
on conflict (email) do nothing;`}</pre>
        <div className="mt-4">
          <CopyButton
            value={"insert into public.admin_allowlist (email)\nvalues ('person@example.com')\non conflict (email) do nothing;"}
            label="Copy SQL"
          />
        </div>
      </section>

      <section className="glass-panel p-6 sm:p-8">
        <h2 className="text-2xl font-black tracking-tight">McOS client API</h2>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          JSON over HTTPS. After sign-in, McOS sends <code>Authorization: Bearer &lt;token&gt;</code> on every call;
          responses stay small and stable for the native client, errors carry a clear code and message, and every
          query is scoped to the signed-in account — no user can ever see another user's data.
        </p>
        <div className="mt-6 overflow-x-auto">
          <table className="table-shell min-w-[46rem]">
            <thead>
              <tr>
                <th>Method</th>
                <th>Endpoint</th>
                <th>Auth</th>
                <th>What it does</th>
              </tr>
            </thead>
            <tbody>
              {API_ENDPOINTS.map((endpoint) => (
                <tr key={`${endpoint.method} ${endpoint.path}`}>
                  <td><span className="status-pill">{endpoint.method}</span></td>
                  <td className="font-mono text-sm font-bold">{endpoint.path}</td>
                  <td>{endpoint.auth}</td>
                  <td className="text-muted-foreground">{endpoint.purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-5 text-muted-foreground">
          Website-internal writes (this admin area, profile, support form) do not use these endpoints — they go
          through authenticated server functions with the same server-side admin check.
        </p>
      </section>
    </div>
  );
}
