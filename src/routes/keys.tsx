import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Eye, EyeOff, KeyRound, Monitor } from "lucide-react";
import { toast } from "sonner";
import { CopyButton } from "@/components/CopyButton";
import { PageHeader } from "@/components/PageHeader";
import { RequireAccount } from "@/components/RequireAccount";
import { EmptyState, LoadingState } from "@/components/States";
import { Button } from "@/components/ui/button";
import { pageHead } from "@/lib/head";
import { formatDate, friendlyError } from "@/lib/format";
import type { Activation, KeySummary } from "@/lib/types";
import { claimProductKey, deactivateDevice, listMyKeys, revealMyKey } from "@/lib/platform.functions";

export const Route = createFileRoute("/keys")({
  head: () => pageHead("My Keys — Your McOS product keys", "Reveal and copy your McOS product keys, see which devices each key activated, and deactivate a device to free a slot."),
  component: KeysPage,
});

type KeyWithActivations = KeySummary & { activations?: Activation[] };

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

function KeysPage() {
  return (
    <RequireAccount title="Sign in to see your product keys">
      <KeysContent />
    </RequireAccount>
  );
}

function KeysContent() {
  const queryClient = useQueryClient();
  const fetchKeys = useServerFn(listMyKeys);
  const reveal = useServerFn(revealMyKey);
  const deactivate = useServerFn(deactivateDevice);
  const claim = useServerFn(claimProductKey);
  const [claimedKey, setClaimedKey] = useState<string | null>(null);

  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [revealingId, setRevealingId] = useState<string | null>(null);
  const [confirmDeactivateId, setConfirmDeactivateId] = useState<string | null>(null);

  const keysQuery = useQuery({
    queryKey: ["my-keys"],
    queryFn: async () => asArray<KeyWithActivations>(await fetchKeys(), "keys"),
  });

  const deactivateMutation = useMutation({
    mutationFn: (activationId: string) => deactivate({ data: { activationId } }),
    onSuccess: () => {
      toast.success("Device deactivated. That slot is free again.");
      setConfirmDeactivateId(null);
      void queryClient.invalidateQueries({ queryKey: ["my-keys"] });
      void queryClient.invalidateQueries({ queryKey: ["my-devices"] });
    },
    onError: (cause) => toast.error(friendlyError(cause)),
  });


  const claimMutation = useMutation({
    mutationFn: () => claim(),
    onSuccess: (result) => {
      setClaimedKey(result.key);
      toast.success("Your product key is ready.");
      void queryClient.invalidateQueries({ queryKey: ["my-keys"] });
    },
    onError: (cause) => toast.error(friendlyError(cause)),
  });

  async function toggleReveal(keyId: string) {
    if (revealed[keyId]) {
      setRevealed((current) => {
        const next = { ...current };
        delete next[keyId];
        return next;
      });
      return;
    }
    setRevealingId(keyId);
    try {
      const result = (await reveal({ data: { keyId } })) as { key?: string } | string;
      const key = typeof result === "string" ? result : result?.key;
      if (!key) throw new Error("Your key could not be revealed. Please try again.");
      setRevealed((current) => ({ ...current, [keyId]: key }));
    } catch (cause) {
      toast.error(friendlyError(cause));
    } finally {
      setRevealingId(null);
    }
  }

  const keys = keysQuery.data ?? [];

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="My Keys"
        title="Your product keys, kept private."
        description="Only the last group is shown until you reveal a key. Each key activates a limited number of devices — deactivate one here to free a slot for a new PC."
      />


      {claimedKey ? (
        <div className="glass-panel mb-6 p-6 text-center">
          <p className="eyebrow">Your McOS product key</p>
          <code className="mt-2 block break-all font-mono text-xl font-black tracking-wider">{claimedKey}</code>
          <div className="mt-4 flex justify-center"><CopyButton value={claimedKey} label="Copy key" /></div>
          <p className="mt-3 text-muted-foreground">Enter it in McOS Settings &gt; Activation on your PC.</p>
        </div>
      ) : null}
      {keysQuery.isPending ? (
        <LoadingState label="Loading your keys…" />
      ) : keysQuery.isError ? (
        <div className="glass-panel p-8 text-center">
          <h2 className="text-2xl font-bold">Your keys could not be loaded</h2>
          <p className="mt-3 text-lg text-muted-foreground">{friendlyError(keysQuery.error)}</p>
          <Button type="button" className="gradient-button mt-6" onClick={() => void keysQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : keys.length === 0 ? (
        <EmptyState
          title="No product keys yet"
          body="Claim your personal product key here, ready to activate your PCs."
          action={
            <Button type="button" className="gradient-button" disabled={claimMutation.isPending} onClick={() => claimMutation.mutate()}>
              {claimMutation.isPending ? "Claiming…" : "Claim my product key"}
            </Button>
          }
        />
      ) : (
        <ul className="space-y-5">
          {keys.map((key) => {
            const activations = key.activations ?? [];
            const activeCount = activations.filter((activation) => !activation.revoked_at).length;
            const revoked = key.status === "revoked" || Boolean(key.revoked_at);
            const shownKey = revealed[key.id];
            return (
              <li key={key.id} className="glass-panel p-6 sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <span className="icon-tile h-14 w-14 shrink-0">
                      <KeyRound className="h-7 w-7" aria-hidden="true" />
                    </span>
                    <div>
                      <h2 className="font-mono text-2xl font-black tracking-wide">
                        {shownKey ?? `•••••-•••••-•••••-•••••-${key.last_group}`}
                      </h2>
                      <p className="mt-1 text-muted-foreground">
                        Issued {formatDate(key.created_at)}
                        {key.version ? ` · for McOS ${key.version}` : ""}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <span className="status-pill">{revoked ? "Revoked" : "Active"}</span>
                        <span className="status-pill">
                          {activeCount} of {key.device_limit} device{key.device_limit === 1 ? "" : "s"} activated
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={revealingId === key.id}
                      onClick={() => void toggleReveal(key.id)}
                    >
                      {shownKey ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                      {revealingId === key.id ? "Revealing…" : shownKey ? "Hide key" : "Reveal key"}
                    </Button>
                    {shownKey ? <CopyButton value={shownKey} label="Copy key" /> : null}
                  </div>
                </div>

                {revoked ? (
                  <p className="mt-5 leading-7 text-muted-foreground">
                    This key has been revoked and can no longer activate devices. Your cloud files and account are not
                    affected — contact Support if you think this is a mistake.
                  </p>
                ) : null}

                <h3 className="mt-7 text-lg font-black">Activated devices</h3>
                {activations.length === 0 ? (
                  <p className="mt-2 leading-7 text-muted-foreground">
                    No devices have used this key yet. Enter it during McOS setup or in Settings on your PC to activate.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-border">
                    {activations.map((activation) => {
                      const confirming = confirmDeactivateId === activation.id;
                      return (
                        <li key={activation.id} className="py-4">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <Monitor className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                              <div>
                                <p className="font-semibold">{activation.device_name ?? "McOS PC"}</p>
                                <p className="text-sm text-muted-foreground">
                                  {activation.model ? `${activation.model} · ` : ""}
                                  {activation.revoked_at
                                    ? `Deactivated ${formatDate(activation.revoked_at)}`
                                    : `Activated ${formatDate(activation.created_at)}`}
                                </p>
                              </div>
                            </div>
                            {activation.revoked_at ? (
                              <span className="status-pill">Deactivated</span>
                            ) : confirming ? null : (
                              <Button type="button" variant="outline" size="sm" onClick={() => setConfirmDeactivateId(activation.id)}>
                                Deactivate
                              </Button>
                            )}
                          </div>
                          {confirming ? (
                            <div className="mt-3 rounded-2xl border border-destructive/50 bg-destructive/10 p-4" role="alert">
                              <p className="leading-7">
                                Deactivate <strong>{activation.device_name ?? "this device"}</strong>? It will fall back to
                                unactivated McOS — personal files stay accessible — and this key gets a free slot.
                              </p>
                              <div className="mt-3 flex flex-wrap gap-2">
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="sm"
                                  disabled={deactivateMutation.isPending}
                                  onClick={() => deactivateMutation.mutate(activation.id)}
                                >
                                  {deactivateMutation.isPending ? "Deactivating…" : "Yes, deactivate"}
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={deactivateMutation.isPending}
                                  onClick={() => setConfirmDeactivateId(null)}
                                >
                                  Keep activated
                                </Button>
                              </div>
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
