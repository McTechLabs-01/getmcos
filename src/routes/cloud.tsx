import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowRight, Folder, Monitor } from "lucide-react";
import { contentQuery } from "@/lib/queries";
import { pageHead } from "@/lib/head";
import { ContentBlocks } from "@/components/ContentBlocks";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/components/AuthProvider";

export const Route = createFileRoute("/cloud")({
  loader: ({ context }) => context.queryClient.ensureQueryData(contentQuery("cloud")),
  head: () => pageHead("McOS Cloud — Your files and settings, ready on any McOS PC", "Back up files, settings, and personalization with 5 GB to start, private storage, device backups, and restore on a new PC."),
  component: CloudPage,
});

function CloudPage() {
  const { data: blocks } = useSuspenseQuery(contentQuery("cloud"));
  const { user, profile } = useAuth();
  return <div className="page-shell"><PageHeader eyebrow="McOS Cloud" title="Your stuff can follow you to your next PC." description="Files, settings, and personal touches live together in one private account. Start with 5 GB and see exactly what you have used."><Button asChild className="gradient-button"><Link to="/files"><Folder className="h-5 w-5" />Open Cloud Files<ArrowRight className="h-5 w-5" /></Link></Button><Button asChild variant="outline"><Link to="/devices"><Monitor className="h-5 w-5" />{user ? "View my devices" : "Sign in to view devices"}</Link></Button></PageHeader><ContentBlocks blocks={blocks} section="explainer" /><section className="glass-panel mt-12 p-8 sm:p-10"><div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between"><div><p className="eyebrow">Your cloud dashboard</p><h2 className="mt-3 text-3xl font-black tracking-tight">{user ? `Welcome back, ${profile?.display_name ?? "McOS user"}.` : "Your private space is waiting."}</h2><p className="mt-3 max-w-2xl text-lg leading-8 text-muted-foreground">{user ? `Your current plan is ${profile?.plan ?? "Free"}. Open Cloud Files to upload, organize, download, rename, search, and delete your files.` : "Sign in to see your storage meter, files, device backups, and PCs. Nothing is publicly visible."}</p></div><Button asChild className="gradient-button shrink-0"><Link to="/files">{user ? "Open my files" : "Sign in"}<ArrowRight className="h-5 w-5" /></Link></Button></div></section><section className="mt-12"><h2 className="text-3xl font-black tracking-tight">Restore without the guesswork</h2><ol className="mt-6 grid gap-4 md:grid-cols-3">{["Sign in on your new McOS PC", "Choose one of your registered devices", "Restore its settings and personalization backup"].map((step, index) => <li key={step} className="glass-subtle p-6"><span className="text-4xl font-black gradient-text">{index + 1}</span><p className="mt-4 text-lg font-semibold leading-7">{step}</p></li>)}</ol></section></div>;
}
