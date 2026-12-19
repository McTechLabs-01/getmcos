import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";
import { pageHead } from "@/lib/head";
import { McosWordmark } from "@/components/McosLogo";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/format";
import { passkeysSupported, signInWithPasskey } from "@/lib/passkey-web";
import { KeyRound } from "lucide-react";

export const Route = createFileRoute("/sign-in")({ head: () => pageHead("Sign in to McOS — One account for website and PC", "Sign in or create your McOS account for cloud files, devices, product keys, and personalization."), component: SignInPage });
function SignInPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"sign-in" | "sign-up" | "forgot">("sign-in");
  const [form, setForm] = useState({ email: "", password: "", name: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      if (mode === "forgot") {
        const { error: cause } = await supabase.auth.resetPasswordForEmail(form.email, { redirectTo: `${window.location.origin}/reset-password` });
        if (cause) throw cause;
        setMessage("Check your email for a secure password-reset link.");
      } else if (mode === "sign-up") {
        const { error: cause } = await supabase.auth.signUp({ email: form.email, password: form.password, options: { emailRedirectTo: `${window.location.origin}/auth/callback`, data: { display_name: form.name } } });
        if (cause) throw cause;
        setMessage("Your account was created. Check your email to confirm it before signing in.");
      } else {
        const { error: cause } = await supabase.auth.signInWithPassword({ email: form.email, password: form.password });
        if (cause) throw cause;
        await navigate({ to: "/files" });
      }
    } catch (cause) { setError(friendlyError(cause)); } finally { setBusy(false); }
  }
  async function passkey() {
    setBusy(true); setError("");
    try { await signInWithPasskey(); await navigate({ to: "/files" }); }
    catch (cause) { setError(friendlyError(cause)); setBusy(false); }
  }
  async function social(provider: "google" | "lovable") {
    setBusy(true); setError("");
    const result = await lovable.auth.signInWithOAuth(provider, { redirect_uri: window.location.origin });
    if (result.error) { setError(result.error.message); setBusy(false); }
    if (!result.redirected) { setBusy(false); await navigate({ to: "/files" }); }
  }
  return <div className="page-shell flex min-h-[85vh] items-center justify-center"><div className="glass-panel w-full max-w-xl p-7 sm:p-10"><McosWordmark className="justify-center" /><h1 className="mt-8 text-center text-3xl font-black tracking-tight">{mode === "sign-up" ? "Create your McOS account" : mode === "forgot" ? "Reset your password" : "Welcome back"}</h1><p className="mt-3 text-center text-lg leading-8 text-muted-foreground">One account for this website, McOS Cloud, and your McOS PC.</p><div className="mt-7 grid gap-3 sm:grid-cols-2"><Button type="button" className="google-sign-in" onClick={() => void social("google")} disabled={busy}><svg aria-hidden="true" className="h-[18px] w-[18px]" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>Continue with Google</Button><Button type="button" variant="outline" className="min-h-11" onClick={() => void social("lovable")} disabled={busy}><LovableMark className="h-[18px] w-[18px]" />Continue with Lovable</Button></div>{mode === "sign-in" && passkeysSupported() ? <Button type="button" className="gradient-button mt-3 w-full" size="lg" onClick={() => void passkey()} disabled={busy}><KeyRound className="h-5 w-5" />{busy ? "Waiting for Windows Hello…" : "Sign in with a passkey"}</Button> : null}<div className="my-6 flex items-center gap-3 text-sm text-muted-foreground"><span className="h-px flex-1 bg-border" />or use email<span className="h-px flex-1 bg-border" /></div><form onSubmit={(event) => void submit(event)} className="space-y-5">{mode === "sign-up" ? <div><label className="form-label" htmlFor="name">Display name</label><input id="name" className="form-input" value={form.name} onChange={(e) => setForm({...form,name:e.target.value})} minLength={2} maxLength={60} autoComplete="name" required /></div> : null}<div><label className="form-label" htmlFor="email">Email address</label><input id="email" className="form-input" type="email" value={form.email} onChange={(e) => setForm({...form,email:e.target.value})} autoComplete="email" required /></div>{mode !== "forgot" ? <div><label className="form-label" htmlFor="password">Password</label><input id="password" className="form-input" type="password" value={form.password} onChange={(e) => setForm({...form,password:e.target.value})} minLength={8} autoComplete={mode === "sign-up" ? "new-password" : "current-password"} required /></div> : null}{error ? <p className="form-error" role="alert">{error}</p> : null}{message ? <p className="rounded-xl bg-success/10 p-4 text-success" role="status">{message}</p> : null}<Button type="submit" className="gradient-button w-full" size="lg" disabled={busy}>{busy ? "Please wait…" : mode === "sign-up" ? "Create my account" : mode === "forgot" ? "Email me a reset link" : "Sign in"}</Button></form><div className="mt-6 flex flex-wrap justify-center gap-4 text-sm"><button type="button" className="underline" onClick={() => { setMode(mode === "sign-up" ? "sign-in" : "sign-up"); setError(""); setMessage(""); }}>{mode === "sign-up" ? "Already have an account? Sign in" : "New here? Create your McOS account"}</button>{mode !== "forgot" ? <button type="button" className="underline" onClick={() => { setMode("forgot"); setError(""); setMessage(""); }}>Forgot password?</button> : <button type="button" className="underline" onClick={() => setMode("sign-in")}>Back to sign in</button>}</div></div></div>;
}
