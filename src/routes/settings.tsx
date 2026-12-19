import { useEffect, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Camera, KeyRound, LogOut, Trash2, UserRound } from "lucide-react";
import { addPasskey, listPasskeys, passkeysSupported, removePasskey, type PasskeyInfo } from "@/lib/passkey-web";
import { toast } from "sonner";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/PageHeader";
import { RequireAccount } from "@/components/RequireAccount";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { deleteMyAccount, updateProfile } from "@/lib/account.functions";
import { pageHead } from "@/lib/head";
import { formatDate, friendlyError } from "@/lib/format";

export const Route = createFileRoute("/settings")({
  head: () => pageHead("Settings — Your McOS account", "Update your display name and avatar, change your password, sign out everywhere, or delete your McOS account."),
  component: SettingsPage,
});

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

function SettingsPage() {
  return (
    <RequireAccount title="Sign in to open Settings">
      <SettingsContent />
    </RequireAccount>
  );
}

function SettingsContent() {
  const navigate = useNavigate();
  const { user, profile, avatarUrl, refreshProfile, signOut } = useAuth();
  const saveProfile = useServerFn(updateProfile);
  const deleteAccount = useServerFn(deleteMyAccount);
  const avatarInput = useRef<HTMLInputElement>(null);

  const [displayName, setDisplayName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const [confirmSignOutEverywhere, setConfirmSignOutEverywhere] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const [passkeys, setPasskeys] = useState<PasskeyInfo[] | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (profile && !nameTouched) setDisplayName(profile.display_name);
  }, [profile, nameTouched]);

  useEffect(() => {
    let mounted = true;
    void listPasskeys().then((items) => { if (mounted) setPasskeys(items); }).catch(() => { if (mounted) setPasskeys([]); });
    return () => { mounted = false; };
  }, []);

  async function refreshPasskeys() {
    try { setPasskeys(await listPasskeys()); } catch { setPasskeys([]); }
  }

  async function submitAddPasskey() {
    setPasskeyBusy(true);
    try { await addPasskey(); toast.success("Passkey added. You can sign in with Windows Hello here and in McOS Home."); await refreshPasskeys(); }
    catch (cause) { toast.error(friendlyError(cause)); }
    finally { setPasskeyBusy(false); }
  }

  async function submitRemovePasskey(id: string) {
    setPasskeyBusy(true);
    try { await removePasskey(id); toast.success("Passkey removed."); await refreshPasskeys(); }
    catch (cause) { toast.error(friendlyError(cause)); }
    finally { setPasskeyBusy(false); }
  }

  useEffect(() => {
    return () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    };
  }, [avatarPreview]);

  function chooseAvatar(file: File | null) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Choose an image file for your avatar.");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      toast.error("That image is over 5 MB. Choose a smaller one.");
      return;
    }
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  }

  async function submitProfile(event: React.FormEvent) {
    event.preventDefault();
    if (!user) return;
    const name = displayName.trim();
    if (name.length < 2 || name.length > 60) {
      toast.error("Use a display name between 2 and 60 characters.");
      return;
    }
    setSavingProfile(true);
    let uploadedPath: string | null = null;
    try {
      let avatarPath = profile?.avatar_path ?? null;
      if (avatarFile) {
        const extension = (avatarFile.name.split(".").pop() ?? "png").toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
        uploadedPath = `${user.id}/avatar-${Date.now()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from("avatars")
          .upload(uploadedPath, avatarFile, { contentType: avatarFile.type, upsert: false });
        if (uploadError) throw uploadError;
        avatarPath = uploadedPath;
      }
      await saveProfile({ data: { displayName: name, avatarPath } });
      if (uploadedPath && profile?.avatar_path && profile.avatar_path !== uploadedPath) {
        await supabase.storage.from("avatars").remove([profile.avatar_path]);
      }
      setAvatarFile(null);
      setAvatarPreview(null);
      if (avatarInput.current) avatarInput.current.value = "";
      setNameTouched(false);
      await refreshProfile();
      toast.success("Profile saved.");
    } catch (cause) {
      if (uploadedPath) await supabase.storage.from("avatars").remove([uploadedPath]);
      toast.error(friendlyError(cause));
    } finally {
      setSavingProfile(false);
    }
  }

  async function submitPassword(event: React.FormEvent) {
    event.preventDefault();
    if (password.length < 8) {
      toast.error("Use a password of at least 8 characters.");
      return;
    }
    if (password !== passwordConfirm) {
      toast.error("Those passwords do not match. Type the same one twice.");
      return;
    }
    setSavingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setPassword("");
      setPasswordConfirm("");
      toast.success("Password changed. Use the new one next time you sign in.");
    } catch (cause) {
      toast.error(friendlyError(cause));
    } finally {
      setSavingPassword(false);
    }
  }

  async function signOutEverywhere() {
    setSigningOut(true);
    try {
      await signOut(true);
      toast.success("Signed out everywhere, including this browser.");
      await navigate({ to: "/sign-in" });
    } catch (cause) {
      toast.error(friendlyError(cause));
      setSigningOut(false);
    }
  }

  async function submitDelete(event: React.FormEvent) {
    event.preventDefault();
    if (deleteConfirmation !== "DELETE") return;
    setDeleting(true);
    try {
      await deleteAccount({ data: { confirmation: "DELETE" } });
      try {
        await signOut();
      } catch {
        // The account is already gone; a stale local session is cleared on the next load.
      }
      toast.success("Your account and its data have been deleted.");
      await navigate({ to: "/" });
    } catch (cause) {
      toast.error(friendlyError(cause));
      setDeleting(false);
    }
  }

  const shownAvatar = avatarPreview ?? avatarUrl;

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Settings"
        title="Make this account yours."
        description="Your name and picture follow you across the website and your McOS PCs. Manage your password and sessions here too."
      />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="glass-panel p-6 sm:p-8">
          <h2 className="text-2xl font-black tracking-tight">Profile</h2>
          <form className="mt-6 space-y-5" onSubmit={(event) => void submitProfile(event)}>
            <div className="flex items-center gap-4">
              <span className="icon-tile h-20 w-20 shrink-0 overflow-hidden rounded-full">
                {shownAvatar ? (
                  <img src={shownAvatar} alt="Your avatar" className="h-full w-full object-cover" />
                ) : (
                  <UserRound className="h-9 w-9" aria-hidden="true" />
                )}
              </span>
              <div>
                <input
                  ref={avatarInput}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  aria-label="Choose a new avatar image"
                  onChange={(event) => chooseAvatar(event.target.files?.[0] ?? null)}
                />
                <Button type="button" variant="outline" disabled={savingProfile} onClick={() => avatarInput.current?.click()}>
                  <Camera className="h-4 w-4" aria-hidden="true" /> {avatarFile ? "Choose a different picture" : "Upload a picture"}
                </Button>
                <p className="mt-2 text-sm text-muted-foreground">
                  {avatarFile ? `${avatarFile.name} — saved when you press Save profile.` : "PNG, JPG, or another image, up to 5 MB."}
                </p>
              </div>
            </div>
            <div>
              <label className="form-label" htmlFor="display-name">
                Display name
              </label>
              <input
                id="display-name"
                className="form-input"
                value={displayName}
                onChange={(event) => {
                  setDisplayName(event.target.value);
                  setNameTouched(true);
                }}
                minLength={2}
                maxLength={60}
                autoComplete="name"
                required
              />
            </div>
            <div>
              <label className="form-label" htmlFor="account-email">
                Email address
              </label>
              <input id="account-email" className="form-input" type="email" value={profile?.email ?? user?.email ?? ""} readOnly />
              <p className="mt-2 text-sm text-muted-foreground">
                {profile?.plan ?? "Free"} plan
                {profile?.created_at ? ` · account created ${formatDate(profile.created_at)}` : ""}
              </p>
            </div>
            <Button type="submit" className="gradient-button" disabled={savingProfile}>
              {savingProfile ? "Saving…" : "Save profile"}
            </Button>
          </form>
        </section>

        <section className="glass-panel p-6 sm:p-8">
          <h2 className="text-2xl font-black tracking-tight">Password</h2>
          <p className="mt-2 leading-7 text-muted-foreground">
            Change the password for this account. You will stay signed in here; other devices keep their sessions unless you
            sign out everywhere below.
          </p>
          <form className="mt-6 space-y-5" onSubmit={(event) => void submitPassword(event)}>
            <div>
              <label className="form-label" htmlFor="new-password">
                New password
              </label>
              <input
                id="new-password"
                className="form-input"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={8}
                autoComplete="new-password"
                required
              />
            </div>
            <div>
              <label className="form-label" htmlFor="confirm-password">
                Type it again
              </label>
              <input
                id="confirm-password"
                className="form-input"
                type="password"
                value={passwordConfirm}
                onChange={(event) => setPasswordConfirm(event.target.value)}
                minLength={8}
                autoComplete="new-password"
                required
              />
            </div>
            <Button type="submit" className="gradient-button" disabled={savingPassword}>
              {savingPassword ? "Changing…" : "Change password"}
            </Button>
          </form>
        </section>

        <section className="glass-panel p-6 sm:p-8">
          <h2 className="text-2xl font-black tracking-tight">Passkeys</h2>
          <p className="mt-2 leading-7 text-muted-foreground">
            Sign in with Windows Hello — your face, fingerprint, or PIN — on this website and in McOS Home. A passkey
            added in one place works in both. Your passkey never leaves your device.
          </p>
          {passkeys === null ? (
            <p className="mt-6 text-muted-foreground">Loading your passkeys…</p>
          ) : passkeys.length === 0 ? (
            <p className="mt-6 text-muted-foreground">No passkeys yet.</p>
          ) : (
            <ul className="mt-6 space-y-3">
              {passkeys.map((item) => (
                <li key={item.id} className="glass-subtle flex flex-wrap items-center justify-between gap-3 p-4">
                  <span className="inline-flex items-center gap-3 font-semibold"><KeyRound className="h-5 w-5" aria-hidden="true" />{item.name || "Passkey"}{item.created_at ? <span className="text-sm font-normal text-muted-foreground">added {formatDate(item.created_at)}</span> : null}</span>
                  <Button type="button" variant="outline" disabled={passkeyBusy} onClick={() => void submitRemovePasskey(item.id)}>Remove</Button>
                </li>
              ))}
            </ul>
          )}
          {passkeysSupported() ? (
            <Button type="button" className="gradient-button mt-6" disabled={passkeyBusy} onClick={() => void submitAddPasskey()}>
              <KeyRound className="h-4 w-4" aria-hidden="true" /> {passkeyBusy ? "Waiting for Windows Hello…" : "Add a passkey"}
            </Button>
          ) : (
            <p className="mt-6 text-muted-foreground">This browser does not support passkeys. Try Microsoft Edge or Chrome.</p>
          )}
        </section>

        <section className="glass-panel p-6 sm:p-8">
          <h2 className="text-2xl font-black tracking-tight">Sessions</h2>
          <p className="mt-2 leading-7 text-muted-foreground">
            Lost a PC or signed in somewhere you should not have? Sign out everywhere ends every session for this account,
            including this browser. Your files, devices, and keys stay right where they are.
          </p>
          {confirmSignOutEverywhere ? (
            <div className="mt-6 rounded-2xl border border-border bg-muted/40 p-5" role="alert">
              <p className="leading-7">Sign out on every device and browser, including this one?</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button type="button" className="gradient-button" disabled={signingOut} onClick={() => void signOutEverywhere()}>
                  <LogOut className="h-4 w-4" aria-hidden="true" /> {signingOut ? "Signing out…" : "Yes, sign out everywhere"}
                </Button>
                <Button type="button" variant="outline" disabled={signingOut} onClick={() => setConfirmSignOutEverywhere(false)}>
                  Stay signed in
                </Button>
              </div>
            </div>
          ) : (
            <Button type="button" variant="outline" className="mt-6" onClick={() => setConfirmSignOutEverywhere(true)}>
              <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out everywhere
            </Button>
          )}
        </section>

        <section className="glass-panel border-destructive/40 p-6 sm:p-8">
          <h2 className="text-2xl font-black tracking-tight">Delete account</h2>
          <p className="mt-2 leading-7 text-muted-foreground">
            This permanently deletes your account, cloud files, devices, settings backups, and product keys. There is no
            undo — download anything you want to keep first.
          </p>
          <form className="mt-6 space-y-5" onSubmit={(event) => void submitDelete(event)}>
            <div>
              <label className="form-label" htmlFor="delete-confirmation">
                Type DELETE to confirm
              </label>
              <input
                id="delete-confirmation"
                className="form-input"
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                autoComplete="off"
                placeholder="DELETE"
              />
            </div>
            <Button type="submit" variant="destructive" disabled={deleting || deleteConfirmation !== "DELETE"}>
              <Trash2 className="h-4 w-4" aria-hidden="true" /> {deleting ? "Deleting your account…" : "Delete my account forever"}
            </Button>
          </form>
        </section>
      </div>
    </div>
  );
}
