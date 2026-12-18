import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BadgeCheck, CloudUpload, Monitor, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/PageHeader";
import { RequireAccount } from "@/components/RequireAccount";
import { EmptyState, LoadingState } from "@/components/States";
import { Button } from "@/components/ui/button";
import { pageHead } from "@/lib/head";
import { formatDateTime, friendlyError } from "@/lib/format";
import type { Activation, Device, KeySummary } from "@/lib/types";
import { listDevices, listMyKeys, listSettingsBackups, removeDevice, renameDevice } from "@/lib/platform.functions";

export const Route = createFileRoute("/devices")({
  head: () => pageHead("My Devices — McOS PCs on your account", "See every McOS PC signed in to your account, rename or remove devices, and check settings backups."),
  component: DevicesPage,
});

type KeyWithActivations = KeySummary & { activations?: Activation[] };
type SettingsBackup = {
  id: string;
  device_id: string;
  device_name?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

/** Server functions may return a bare array or a wrapped object; accept both. */
function asArray<T>(value: unknown, ...keys: string[]): T[] {
  if (Array.isArray(value)) return value as T[];
  if (value && typeof value === "object") {
    for (const key of keys) {
      const inner = (value as Record<string, unknown>)[key];
      if (Array.isArray(inner)) return inner as T[];
    }
  }
  return [];
}

function DevicesPage() {
  return (
    <RequireAccount title="Sign in to see your devices">
      <DevicesContent />
    </RequireAccount>
  );
}

function DevicesContent() {
  const queryClient = useQueryClient();
  const fetchDevices = useServerFn(listDevices);
  const fetchKeys = useServerFn(listMyKeys);
  const fetchBackups = useServerFn(listSettingsBackups);
  const rename = useServerFn(renameDevice);
  const remove = useServerFn(removeDevice);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const devicesQuery = useQuery({ queryKey: ["my-devices"], queryFn: async () => asArray<Device>(await fetchDevices(), "devices") });
  const keysQuery = useQuery({ queryKey: ["my-keys"], queryFn: async () => asArray<KeyWithActivations>(await fetchKeys(), "keys") });
  const backupsQuery = useQuery({
    queryKey: ["settings-backups"],
    queryFn: async () => asArray<SettingsBackup>(await fetchBackups(), "backups", "settingsBackups"),
  });

  const activatedDeviceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const key of keysQuery.data ?? []) {
      for (const activation of key.activations ?? []) {
        if (!activation.revoked_at) ids.add(activation.device_id);
      }
    }
    return ids;
  }, [keysQuery.data]);

  const backupByDevice = useMemo(() => {
    const map = new Map<string, SettingsBackup>();
    for (const backup of backupsQuery.data ?? []) map.set(backup.device_id, backup);
    return map;
  }, [backupsQuery.data]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["my-devices"] });
    void queryClient.invalidateQueries({ queryKey: ["my-keys"] });
    void queryClient.invalidateQueries({ queryKey: ["settings-backups"] });
  };

  const renameMutation = useMutation({
    mutationFn: (input: { deviceId: string; deviceName: string }) => rename({ data: input }),
    onSuccess: () => {
      toast.success("Device renamed.");
      setEditingId(null);
      invalidate();
    },
    onError: (cause) => toast.error(friendlyError(cause)),
  });

  const removeMutation = useMutation({
    mutationFn: (deviceId: string) => remove({ data: { deviceId } }),
    onSuccess: () => {
      toast.success("Device removed from your account.");
      setConfirmRemoveId(null);
      invalidate();
    },
    onError: (cause) => toast.error(friendlyError(cause)),
  });

  const devices = devicesQuery.data ?? [];
  const backups = backupsQuery.data ?? [];

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="My Devices"
        title="Your McOS PCs, all in one place."
        description="Every PC signed in to your account shows up here. Rename a device, remove one you no longer use, and see which PCs have a settings backup ready to restore."
      />

      {devicesQuery.isPending ? (
        <LoadingState label="Loading your devices…" />
      ) : devicesQuery.isError ? (
        <div className="glass-panel p-8 text-center">
          <h2 className="text-2xl font-bold">Your devices could not be loaded</h2>
          <p className="mt-3 text-lg text-muted-foreground">{friendlyError(devicesQuery.error)}</p>
          <Button type="button" className="gradient-button mt-6" onClick={() => void devicesQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : devices.length === 0 ? (
        <EmptyState
          title="No devices yet"
          body="Sign in to this same account during McOS setup on a PC and it will appear here, along with its activation status and settings backup."
          action={
            <Button asChild className="gradient-button">
              <Link to="/download">Download McOS</Link>
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-5 lg:grid-cols-2">
          {devices.map((device) => {
            const backup = backupByDevice.get(device.id);
            const activated = activatedDeviceIds.has(device.id);
            const editing = editingId === device.id;
            const confirming = confirmRemoveId === device.id;
            return (
              <li key={device.id} className="glass-panel p-6 sm:p-8">
                <div className="flex items-start gap-4">
                  <span className="icon-tile h-14 w-14 shrink-0">
                    <Monitor className="h-7 w-7" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    {editing ? (
                      <form
                        className="flex flex-wrap items-center gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const name = draftName.trim();
                          if (name.length < 1) {
                            toast.error("Give the device a name first.");
                            return;
                          }
                          renameMutation.mutate({ deviceId: device.id, deviceName: name });
                        }}
                      >
                        <label className="sr-only" htmlFor={`device-name-${device.id}`}>
                          Device name
                        </label>
                        <input
                          id={`device-name-${device.id}`}
                          className="form-input min-w-0 flex-1"
                          value={draftName}
                          onChange={(event) => setDraftName(event.target.value)}
                          maxLength={80}
                          autoFocus
                          required
                        />
                        <Button type="submit" className="gradient-button" disabled={renameMutation.isPending}>
                          {renameMutation.isPending ? "Saving…" : "Save"}
                        </Button>
                        <Button type="button" variant="outline" onClick={() => setEditingId(null)} disabled={renameMutation.isPending}>
                          Cancel
                        </Button>
                      </form>
                    ) : (
                      <h2 className="truncate text-2xl font-black tracking-tight">{device.device_name}</h2>
                    )}
                    <p className="mt-1 text-muted-foreground">
                      {device.model || "Unknown PC"} · McOS {device.mcos_version || "version unknown"}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {activated ? (
                        <span className="status-pill">
                          <BadgeCheck className="h-4 w-4" aria-hidden="true" /> Activated
                        </span>
                      ) : (
                        <span className="status-pill">Not activated</span>
                      )}
                      <span className="status-pill">Last seen {formatDateTime(device.last_seen_at)}</span>
                    </div>
                  </div>
                </div>

                <div className="glass-subtle mt-6 p-5">
                  <p className="flex items-center gap-2 font-bold">
                    <CloudUpload className="h-5 w-5" aria-hidden="true" /> Settings backup
                  </p>
                  {backupsQuery.isPending ? (
                    <p className="mt-2 text-muted-foreground">Checking for a backup…</p>
                  ) : backup ? (
                    <p className="mt-2 leading-7 text-muted-foreground">
                      Backed up {formatDateTime(backup.updated_at ?? backup.created_at)}. To restore it, sign in during McOS
                      setup on your new PC and choose “Restore settings from {device.device_name}”.
                    </p>
                  ) : (
                    <p className="mt-2 leading-7 text-muted-foreground">
                      No settings backup from this PC yet. Once McOS backs up its settings and personalization, you will be
                      able to restore them on a new PC during setup.
                    </p>
                  )}
                </div>

                {confirming ? (
                  <div className="mt-6 rounded-2xl border border-destructive/50 bg-destructive/10 p-5" role="alert">
                    <p className="font-bold">Remove {device.device_name}?</p>
                    <p className="mt-1 leading-7 text-muted-foreground">
                      It will disappear from your account and its activation will end, freeing that key slot. Your cloud
                      files stay safe, and the PC can sign in again later.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="destructive"
                        disabled={removeMutation.isPending}
                        onClick={() => removeMutation.mutate(device.id)}
                      >
                        {removeMutation.isPending ? "Removing…" : "Yes, remove this device"}
                      </Button>
                      <Button type="button" variant="outline" onClick={() => setConfirmRemoveId(null)} disabled={removeMutation.isPending}>
                        Keep it
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-6 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setEditingId(device.id);
                        setDraftName(device.device_name);
                        setConfirmRemoveId(null);
                      }}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" /> Rename
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setConfirmRemoveId(device.id);
                        setEditingId(null);
                      }}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove device
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {backups.length > 0 ? (
        <section className="glass-panel mt-10 p-6 sm:p-8">
          <h2 className="text-2xl font-black tracking-tight">Settings backups</h2>
          <p className="mt-2 max-w-3xl leading-7 text-muted-foreground">
            These backups hold each PC’s settings and personalization, kept separate from your cloud files. Restore one by
            signing in during McOS setup on a new PC and picking the device it came from.
          </p>
          <ul className="mt-5 divide-y divide-border">
            {backups.map((backup) => {
              const device = devices.find((candidate) => candidate.id === backup.device_id);
              return (
                <li key={backup.id} className="flex flex-wrap items-center justify-between gap-2 py-4">
                  <span className="font-semibold">{backup.device_name ?? device?.device_name ?? "Removed device"}</span>
                  <span className="text-muted-foreground">Updated {formatDateTime(backup.updated_at ?? backup.created_at)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
