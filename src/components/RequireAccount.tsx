import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { LockKeyhole } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { LoadingState } from "@/components/States";
import { Button } from "@/components/ui/button";
import { McosWordmark } from "@/components/McosLogo";

export function RequireAccount({ children, title = "Sign in to your McOS account" }: { children: ReactNode; title?: string }) {
  const { user, loading, accountError } = useAuth();
  if (loading) return <LoadingState />;
  if (!user) return <div className="page-shell"><div className="glass-panel mx-auto max-w-2xl p-8 text-center sm:p-12"><McosWordmark className="justify-center" /><LockKeyhole className="mx-auto mt-8 h-10 w-10 text-muted-foreground" /><h1 className="mt-5 text-3xl font-black tracking-tight">{title}</h1><p className="mt-3 text-lg leading-8 text-muted-foreground">{accountError ?? "Use the same account on this website and during McOS setup."}</p><Button asChild className="gradient-button mt-7" size="lg"><Link to="/sign-in">Sign in or create an account</Link></Button></div></div>;
  return <>{children}</>;
}
