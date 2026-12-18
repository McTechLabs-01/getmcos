import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { pageHead } from "@/lib/head";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/format";

export const Route = createFileRoute("/reset-password")({ head: () => pageHead("Reset your McOS password", "Choose a new password for your McOS account after opening your secure recovery link."), component: ResetPasswordPage });
function ResetPasswordPage() {
  const [password, setPassword] = useState(""); const [message, setMessage] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent) { event.preventDefault(); setBusy(true); setError(""); const { error: cause } = await supabase.auth.updateUser({ password }); setBusy(false); if (cause) setError(friendlyError(cause)); else setMessage("Your password was changed. You can now sign in with the new password."); }
  return <div className="page-shell"><form onSubmit={(event) => void submit(event)} className="glass-panel mx-auto max-w-xl p-8 sm:p-10"><h1 className="text-3xl font-black">Choose a new password</h1><p className="mt-3 text-lg text-muted-foreground">Use at least 8 characters. This page is for the secure recovery link sent to your email.</p><label className="form-label mt-7" htmlFor="new-password">New password</label><input id="new-password" type="password" className="form-input" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} autoComplete="new-password" required />{error ? <p className="form-error" role="alert">{error}</p> : null}{message ? <p className="mt-4 text-success" role="status">{message}</p> : null}<Button type="submit" className="gradient-button mt-6" disabled={busy}>{busy ? "Changing password…" : "Change my password"}</Button>{message ? <Button asChild variant="link" className="mt-4"><Link to="/sign-in">Go to sign in</Link></Button> : null}</form></div>;
}
