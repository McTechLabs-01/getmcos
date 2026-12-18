import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronRight, Download, File as FileIcon, Folder, FolderPlus, Pencil, Search, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/PageHeader";
import { RequireAccount } from "@/components/RequireAccount";
import { EmptyState, LoadingState } from "@/components/States";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { getMyAccount } from "@/lib/account.functions";
import { pageHead } from "@/lib/head";
import { formatBytes, formatDateTime, friendlyError } from "@/lib/format";
import type { CloudFile, CloudFolder } from "@/lib/types";

export const Route = createFileRoute("/files")({
  head: () => pageHead("Cloud Files — Your private McOS storage", "Upload, organize, search, download, rename, and delete your private McOS Cloud files."),
  component: FilesPage,
});

function joinPath(folder: string, name: string): string {
  return folder ? `${folder}/${name}` : name;
}

function cleanName(raw: string): string | null {
  const name = raw.trim();
  if (!name || name === "." || name === ".." || name.includes("/") || name.includes("\\")) return null;
  return name;
}

type RenameTarget = { kind: "file" | "folder"; id: string; name: string };
type DeleteTarget = { kind: "file" | "folder"; id: string; name: string; path: string };

function FilesPage() {
  return (
    <RequireAccount title="Sign in to open your cloud files">
      <FilesContent />
    </RequireAccount>
  );
}

function FilesContent() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const fetchAccount = useServerFn(getMyAccount);
  const uploadInput = useRef<HTMLInputElement>(null);

  const [currentPath, setCurrentPath] = useState("");
  const [search, setSearch] = useState("");
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renaming, setRenaming] = useState<RenameTarget | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<DeleteTarget | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const accountQuery = useQuery({ queryKey: ["my-account"], queryFn: () => fetchAccount() });

  const libraryQuery = useQuery({
    queryKey: ["cloud-library", user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      if (!user) return { folders: [] as CloudFolder[], files: [] as CloudFile[] };
      const [foldersResult, filesResult] = await Promise.all([
        supabase.from("cloud_folders").select("id,path,name,parent_path").eq("user_id", user.id).order("name"),
        supabase
          .from("cloud_files")
          .select("id,path,name,folder_path,storage_path,size_bytes,mime_type,updated_at")
          .eq("user_id", user.id)
          .order("name"),
      ]);
      if (foldersResult.error) throw foldersResult.error;
      if (filesResult.error) throw filesResult.error;
      return {
        folders: (foldersResult.data ?? []) as CloudFolder[],
        files: (filesResult.data ?? []) as CloudFile[],
      };
    },
  });

  const folders = useMemo(() => libraryQuery.data?.folders ?? [], [libraryQuery.data]);
  const files = useMemo(() => libraryQuery.data?.files ?? [], [libraryQuery.data]);

  const searching = search.trim().length > 0;
  const visibleFolders = useMemo(() => {
    const term = search.trim().toLowerCase();
    return searching
      ? folders.filter((folder) => folder.name.toLowerCase().includes(term))
      : folders.filter((folder) => folder.parent_path === currentPath);
  }, [folders, currentPath, search, searching]);
  const visibleFiles = useMemo(() => {
    const term = search.trim().toLowerCase();
    return searching
      ? files.filter((file) => file.name.toLowerCase().includes(term))
      : files.filter((file) => file.folder_path === currentPath);
  }, [files, currentPath, search, searching]);

  const quota = accountQuery.data?.profile.storage_quota_bytes ?? 0;
  const used = accountQuery.data?.usedBytes ?? 0;
  const percentUsed = quota > 0 ? Math.min(100, Math.round((used / quota) * 100)) : 0;
  const breadcrumbs = currentPath ? currentPath.split("/") : [];

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ["cloud-library"] });
    void queryClient.invalidateQueries({ queryKey: ["my-account"] });
  }

  function openFolder(path: string) {
    setCurrentPath(path);
    setSearch("");
    setRenaming(null);
    setConfirmDelete(null);
  }

  async function upload(selected: FileList | null) {
    if (!user || !selected || selected.length === 0) return;
    const chosen = Array.from(selected);
    const totalBytes = chosen.reduce((sum, file) => sum + file.size, 0);
    if (quota > 0 && used + totalBytes > quota) {
      toast.error(
        `That upload needs ${formatBytes(totalBytes)}, but only ${formatBytes(Math.max(0, quota - used))} of your ${formatBytes(quota)} is free. Delete something first, then try again.`,
      );
      return;
    }
    setBusy("upload");
    let uploaded = 0;
    const problems: string[] = [];
    try {
      for (const file of chosen) {
        const name = cleanName(file.name);
        if (!name) {
          problems.push(`${file.name}: that name cannot be used.`);
          continue;
        }
        const path = joinPath(currentPath, name);
        if (files.some((existing) => existing.path === path) || folders.some((existing) => existing.path === path)) {
          problems.push(`${name}: a file or folder with that name is already here. Rename or delete it first.`);
          continue;
        }
        const storagePath = `${user.id}/${path}`;
        const { error: uploadError } = await supabase.storage
          .from("cloud-files")
          .upload(storagePath, file, { contentType: file.type || "application/octet-stream", upsert: false });
        if (uploadError) {
          problems.push(`${name}: ${friendlyError(uploadError)}`);
          continue;
        }
        const { error: insertError } = await supabase.from("cloud_files").insert({
          user_id: user.id,
          path,
          name,
          folder_path: currentPath,
          storage_path: storagePath,
          size_bytes: file.size,
          mime_type: file.type || "application/octet-stream",
        });
        if (insertError) {
          await supabase.storage.from("cloud-files").remove([storagePath]);
          problems.push(`${name}: ${friendlyError(insertError)}`);
          continue;
        }
        uploaded += 1;
      }
      if (uploaded > 0) toast.success(uploaded === 1 ? "File uploaded." : `${uploaded} files uploaded.`);
      for (const problem of problems) toast.error(problem);
    } finally {
      setBusy(null);
      if (uploadInput.current) uploadInput.current.value = "";
      refresh();
    }
  }

  async function download(file: CloudFile) {
    setBusy(`download-${file.id}`);
    try {
      const { data, error } = await supabase.storage
        .from("cloud-files")
        .createSignedUrl(file.storage_path, 60, { download: file.name });
      if (error || !data?.signedUrl) throw error ?? new Error("A download link could not be created.");
      const link = document.createElement("a");
      link.href = data.signedUrl;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (cause) {
      toast.error(friendlyError(cause));
    } finally {
      setBusy(null);
    }
  }

  async function createFolder(event: React.FormEvent) {
    event.preventDefault();
    if (!user) return;
    const name = cleanName(newFolderName);
    if (!name) {
      toast.error("Folder names cannot be empty or contain slashes.");
      return;
    }
    const path = joinPath(currentPath, name);
    if (folders.some((folder) => folder.path === path) || files.some((file) => file.path === path)) {
      toast.error("Something with that name is already here.");
      return;
    }
    setBusy("new-folder");
    try {
      const { error } = await supabase
        .from("cloud_folders")
        .insert({ user_id: user.id, path, name, parent_path: currentPath });
      if (error) throw error;
      toast.success(`Folder “${name}” created.`);
      setNewFolderName("");
      setNewFolderOpen(false);
      refresh();
    } catch (cause) {
      toast.error(friendlyError(cause));
    } finally {
      setBusy(null);
    }
  }

  async function submitRename(event: React.FormEvent) {
    event.preventDefault();
    if (!user || !renaming) return;
    const name = cleanName(renaming.name);
    if (!name) {
      toast.error("Names cannot be empty or contain slashes.");
      return;
    }
    setBusy(`rename-${renaming.id}`);
    try {
      if (renaming.kind === "file") {
        const file = files.find((candidate) => candidate.id === renaming.id);
        if (!file) throw new Error("That file could not be found.");
        const path = joinPath(file.folder_path, name);
        if (path !== file.path && (files.some((f) => f.path === path) || folders.some((f) => f.path === path))) {
          throw new Error("Something with that name is already in this folder.");
        }
        const { error } = await supabase.from("cloud_files").update({ name, path }).eq("id", file.id).eq("user_id", user.id);
        if (error) throw error;
      } else {
        const folder = folders.find((candidate) => candidate.id === renaming.id);
        if (!folder) throw new Error("That folder could not be found.");
        const newPath = joinPath(folder.parent_path, name);
        if (newPath !== folder.path && (folders.some((f) => f.path === newPath) || files.some((f) => f.path === newPath))) {
          throw new Error("Something with that name is already in this folder.");
        }
        if (newPath !== folder.path) {
          const prefix = `${folder.path}/`;
          const swap = (value: string) => (value === folder.path ? newPath : `${newPath}/${value.slice(prefix.length)}`);
          // Files first, then subfolders, then the folder itself, so paths never point at a missing parent.
          for (const file of files.filter((f) => f.path.startsWith(prefix))) {
            const { error } = await supabase
              .from("cloud_files")
              .update({ path: swap(file.path), folder_path: swap(file.folder_path) })
              .eq("id", file.id)
              .eq("user_id", user.id);
            if (error) throw error;
          }
          const descendants = folders
            .filter((f) => f.path.startsWith(prefix))
            .sort((a, b) => b.path.length - a.path.length);
          for (const descendant of descendants) {
            const { error } = await supabase
              .from("cloud_folders")
              .update({ path: swap(descendant.path), parent_path: swap(descendant.parent_path) })
              .eq("id", descendant.id)
              .eq("user_id", user.id);
            if (error) throw error;
          }
          const { error } = await supabase
            .from("cloud_folders")
            .update({ name, path: newPath })
            .eq("id", folder.id)
            .eq("user_id", user.id);
          if (error) throw error;
          if (currentPath === folder.path || currentPath.startsWith(prefix)) setCurrentPath(swap(currentPath));
        }
      }
      toast.success("Renamed.");
      setRenaming(null);
      refresh();
    } catch (cause) {
      toast.error(friendlyError(cause));
    } finally {
      setBusy(null);
    }
  }

  async function submitDelete() {
    if (!user || !confirmDelete) return;
    setBusy(`delete-${confirmDelete.id}`);
    try {
      if (confirmDelete.kind === "file") {
        const file = files.find((candidate) => candidate.id === confirmDelete.id);
        if (!file) throw new Error("That file could not be found.");
        const { error: storageError } = await supabase.storage.from("cloud-files").remove([file.storage_path]);
        if (storageError) throw storageError;
        const { error } = await supabase.from("cloud_files").delete().eq("id", file.id).eq("user_id", user.id);
        if (error) throw error;
      } else {
        const prefix = `${confirmDelete.path}/`;
        const doomedFiles = files.filter((file) => file.path.startsWith(prefix));
        const doomedFolders = folders.filter((folder) => folder.path === confirmDelete.path || folder.path.startsWith(prefix));
        if (doomedFiles.length > 0) {
          const { error: storageError } = await supabase.storage
            .from("cloud-files")
            .remove(doomedFiles.map((file) => file.storage_path));
          if (storageError) throw storageError;
          const { error } = await supabase
            .from("cloud_files")
            .delete()
            .in("id", doomedFiles.map((file) => file.id))
            .eq("user_id", user.id);
          if (error) throw error;
        }
        const { error } = await supabase
          .from("cloud_folders")
          .delete()
          .in("id", doomedFolders.map((folder) => folder.id))
          .eq("user_id", user.id);
        if (error) throw error;
        if (currentPath === confirmDelete.path || currentPath.startsWith(prefix)) {
          setCurrentPath(confirmDelete.path.includes("/") ? confirmDelete.path.slice(0, confirmDelete.path.lastIndexOf("/")) : "");
        }
      }
      toast.success(confirmDelete.kind === "file" ? "File deleted." : "Folder deleted.");
      setConfirmDelete(null);
      refresh();
    } catch (cause) {
      toast.error(friendlyError(cause));
    } finally {
      setBusy(null);
    }
  }

  const isEmpty = visibleFolders.length === 0 && visibleFiles.length === 0;

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Cloud Files"
        title="Your files, private and ready anywhere."
        description="Upload files, organize them in folders, and download them on any PC. Only your account can see them."
      />

      <section className="glass-panel p-6 sm:p-8" aria-label="Storage usage">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">{accountQuery.data?.profile.plan ?? "Free"} plan</p>
            <h2 className="mt-2 text-3xl font-black tracking-tight">
              {accountQuery.isPending ? "Checking your storage…" : `${formatBytes(used)} of ${formatBytes(quota)} used`}
            </h2>
          </div>
          <p className="text-muted-foreground">
            {accountQuery.isError
              ? friendlyError(accountQuery.error)
              : quota > 0
                ? `${formatBytes(Math.max(0, quota - used))} free · ${percentUsed}% full`
                : ""}
          </p>
        </div>
        <div
          className="mt-5 h-3 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percentUsed}
          aria-label="Cloud storage used"
        >
          <div className="progress-fill" style={{ width: `${percentUsed}%` }} />
        </div>
      </section>

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <input
          ref={uploadInput}
          type="file"
          multiple
          className="sr-only"
          aria-label="Choose files to upload"
          onChange={(event) => void upload(event.target.files)}
        />
        <Button
          type="button"
          className="gradient-button"
          disabled={busy !== null || accountQuery.isPending}
          onClick={() => uploadInput.current?.click()}
        >
          <Upload className="h-5 w-5" aria-hidden="true" />
          {busy === "upload" ? "Uploading…" : `Upload to ${currentPath || "Cloud Files"}`}
        </Button>
        <Button type="button" variant="outline" disabled={busy !== null} onClick={() => setNewFolderOpen((open) => !open)}>
          <FolderPlus className="h-5 w-5" aria-hidden="true" /> New folder
        </Button>
        <div className="relative min-w-56 flex-1 sm:max-w-sm sm:ml-auto">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <label className="sr-only" htmlFor="cloud-search">
            Search all cloud files and folders
          </label>
          <input
            id="cloud-search"
            className="form-input pl-12"
            type="search"
            placeholder="Search all files and folders…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>

      {newFolderOpen ? (
        <form className="glass-panel mt-5 flex flex-wrap items-end gap-3 p-5" onSubmit={(event) => void createFolder(event)}>
          <div className="min-w-56 flex-1">
            <label className="form-label" htmlFor="new-folder-name">
              Folder name in {currentPath || "Cloud Files"}
            </label>
            <input
              id="new-folder-name"
              className="form-input"
              value={newFolderName}
              onChange={(event) => setNewFolderName(event.target.value)}
              maxLength={120}
              autoFocus
              required
            />
          </div>
          <Button type="submit" className="gradient-button" disabled={busy !== null}>
            {busy === "new-folder" ? "Creating…" : "Create folder"}
          </Button>
          <Button type="button" variant="outline" disabled={busy !== null} onClick={() => setNewFolderOpen(false)}>
            Cancel
          </Button>
        </form>
      ) : null}

      <nav className="mt-7 flex flex-wrap items-center gap-1 text-lg" aria-label="Folder path">
        <button type="button" className="rounded-lg px-2 py-1 font-bold underline-offset-4 hover:underline" onClick={() => openFolder("")}>
          Cloud Files
        </button>
        {breadcrumbs.map((segment, index) => {
          const path = breadcrumbs.slice(0, index + 1).join("/");
          const last = index === breadcrumbs.length - 1;
          return (
            <span key={path} className="flex items-center gap-1">
              <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              {last && !searching ? (
                <span className="px-2 py-1 font-bold" aria-current="page">
                  {segment}
                </span>
              ) : (
                <button
                  type="button"
                  className="rounded-lg px-2 py-1 font-bold underline-offset-4 hover:underline"
                  onClick={() => openFolder(path)}
                >
                  {segment}
                </button>
              )}
            </span>
          );
        })}
        {searching ? <span className="ml-2 text-muted-foreground">— results for “{search.trim()}” everywhere</span> : null}
      </nav>

      <div className="mt-5">
        {libraryQuery.isPending ? (
          <LoadingState label="Loading your cloud files…" />
        ) : libraryQuery.isError ? (
          <div className="glass-panel p-8 text-center">
            <h2 className="text-2xl font-bold">Your files could not be loaded</h2>
            <p className="mt-3 text-lg text-muted-foreground">{friendlyError(libraryQuery.error)}</p>
            <Button type="button" className="gradient-button mt-6" onClick={() => void libraryQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : isEmpty ? (
          <EmptyState
            title={searching ? "Nothing matches that search" : currentPath ? "This folder is empty" : "No cloud files yet"}
            body={
              searching
                ? "Try a shorter name, or clear the search to browse your folders."
                : "Upload a file or create a folder to get started. Everything here is private to your account."
            }
            action={
              searching ? (
                <Button type="button" variant="outline" onClick={() => setSearch("")}>
                  Clear search
                </Button>
              ) : (
                <Button type="button" className="gradient-button" disabled={busy !== null} onClick={() => uploadInput.current?.click()}>
                  <Upload className="h-5 w-5" aria-hidden="true" /> Upload your first file
                </Button>
              )
            }
          />
        ) : (
          <ul className="glass-panel divide-y divide-border overflow-hidden">
            {visibleFolders.map((folder) => (
              <li key={folder.id} className="p-4 sm:px-6">
                {renaming?.kind === "folder" && renaming.id === folder.id ? (
                  <RenameForm
                    value={renaming.name}
                    busy={busy === `rename-${folder.id}`}
                    onChange={(name) => setRenaming({ ...renaming, name })}
                    onSubmit={submitRename}
                    onCancel={() => setRenaming(null)}
                  />
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      onClick={() => openFolder(folder.path)}
                    >
                      <Folder className="h-7 w-7 shrink-0" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block truncate text-lg font-bold">{folder.name}</span>
                        <span className="block truncate text-sm text-muted-foreground">
                          Folder{searching ? ` · ${folder.parent_path || "Cloud Files"}` : ""}
                        </span>
                      </span>
                    </button>
                    <RowActions
                      busy={busy !== null}
                      onRename={() => {
                        setRenaming({ kind: "folder", id: folder.id, name: folder.name });
                        setConfirmDelete(null);
                      }}
                      onDelete={() => {
                        setConfirmDelete({ kind: "folder", id: folder.id, name: folder.name, path: folder.path });
                        setRenaming(null);
                      }}
                    />
                  </div>
                )}
                {confirmDelete?.kind === "folder" && confirmDelete.id === folder.id ? (
                  <DeleteConfirm
                    message={`Delete “${folder.name}” and everything inside it? This cannot be undone.`}
                    busy={busy === `delete-${folder.id}`}
                    onConfirm={() => void submitDelete()}
                    onCancel={() => setConfirmDelete(null)}
                  />
                ) : null}
              </li>
            ))}
            {visibleFiles.map((file) => (
              <li key={file.id} className="p-4 sm:px-6">
                {renaming?.kind === "file" && renaming.id === file.id ? (
                  <RenameForm
                    value={renaming.name}
                    busy={busy === `rename-${file.id}`}
                    onChange={(name) => setRenaming({ ...renaming, name })}
                    onSubmit={submitRename}
                    onCancel={() => setRenaming(null)}
                  />
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <FileIcon className="h-7 w-7 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="truncate text-lg font-bold">{file.name}</p>
                        <p className="truncate text-sm text-muted-foreground">
                          {formatBytes(file.size_bytes)} · Updated {formatDateTime(file.updated_at)}
                          {searching ? ` · ${file.folder_path || "Cloud Files"}` : ""}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy !== null}
                      onClick={() => void download(file)}
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                      {busy === `download-${file.id}` ? "Preparing…" : "Download"}
                    </Button>
                    <RowActions
                      busy={busy !== null}
                      onRename={() => {
                        setRenaming({ kind: "file", id: file.id, name: file.name });
                        setConfirmDelete(null);
                      }}
                      onDelete={() => {
                        setConfirmDelete({ kind: "file", id: file.id, name: file.name, path: file.path });
                        setRenaming(null);
                      }}
                    />
                  </div>
                )}
                {confirmDelete?.kind === "file" && confirmDelete.id === file.id ? (
                  <DeleteConfirm
                    message={`Delete “${file.name}”? This cannot be undone.`}
                    busy={busy === `delete-${file.id}`}
                    onConfirm={() => void submitDelete()}
                    onCancel={() => setConfirmDelete(null)}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function RowActions({ busy, onRename, onDelete }: { busy: boolean; onRename: () => void; onDelete: () => void }) {
  return (
    <>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onRename}>
        <Pencil className="h-4 w-4" aria-hidden="true" /> Rename
      </Button>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onDelete}>
        <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
      </Button>
    </>
  );
}

function RenameForm({
  value,
  busy,
  onChange,
  onSubmit,
  onCancel,
}: {
  value: string;
  busy: boolean;
  onChange: (name: string) => void;
  onSubmit: (event: React.FormEvent) => Promise<void>;
  onCancel: () => void;
}) {
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => void onSubmit(event)}>
      <label className="sr-only" htmlFor="rename-name">
        New name
      </label>
      <input
        id="rename-name"
        className="form-input min-w-0 flex-1"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={255}
        autoFocus
        required
      />
      <Button type="submit" className="gradient-button" disabled={busy}>
        {busy ? "Renaming…" : "Save name"}
      </Button>
      <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
        Cancel
      </Button>
    </form>
  );
}

function DeleteConfirm({
  message,
  busy,
  onConfirm,
  onCancel,
}: {
  message: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="mt-3 rounded-2xl border border-destructive/50 bg-destructive/10 p-4" role="alert">
      <p className="leading-7">{message}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={onConfirm}>
          {busy ? "Deleting…" : "Yes, delete"}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onCancel}>
          Keep it
        </Button>
      </div>
    </div>
  );
}
