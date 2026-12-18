import { Cloud, LoaderCircle, LockKeyhole } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { McosWordmark } from "@/components/McosLogo";

export function LoadingState({ label = "Loading your McOS account…" }: { label?: string }) {
  return <div className="flex min-h-[45vh] items-center justify-center gap-3 text-lg text-muted-foreground" role="status"><LoaderCircle className="h-6 w-6 animate-spin" />{label}</div>;
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return <div className="glass-panel flex min-h-72 flex-col items-center justify-center p-8 text-center"><span className="icon-tile h-16 w-16"><Cloud className="h-8 w-8" /></span><h2 className="mt-6 text-2xl font-bold">{title}</h2><p className="mt-3 max-w-xl text-lg leading-8 text-muted-foreground">{body}</p>{action ? <div className="mt-6">{action}</div> : null}</div>;
}

export function RequireAuth({ children, title = "Sign in to continue" }: { children: React.ReactNode; title?: string }) {
  return <><AuthGate title={title} />{children}</>;
}

function AuthGate({ title }: { title: string }) {
  return <div className="auth-gate glass-panel mx-auto max-w-2xl p-8 text-center sm:p-12"><McosWordmark className="justify-center" /><LockKeyhole className="mx-auto mt-8 h-10 w-10 text-muted-foreground" /><h1 className="mt-5 text-3xl font-black tracking-tight">{title}</h1><p className="mt-3 text-lg leading-8 text-muted-foreground">Use the same McOS account on this website and on your PC.</p><Button asChild className="gradient-button mt-7" size="lg"><Link to="/sign-in">Sign in or create an account</Link></Button></div>;
}
