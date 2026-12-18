import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { contentQuery } from "@/lib/queries";
import { pageHead } from "@/lib/head";
import { ContentBlocks } from "@/components/ContentBlocks";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/features")({
  loader: ({ context }) => context.queryClient.ensureQueryData(contentQuery("features")),
  head: () => pageHead("McOS Features — Friendly on the surface, powerful underneath", "Explore the McOS desktop, Dynamic Island, recovery tools, Linux apps, Cloud backup, activation, rollback, and old-PC performance."),
  component: FeaturesPage,
});

function FeaturesPage() {
  const { data: blocks } = useSuspenseQuery(contentQuery("features"));
  return <div className="page-shell"><PageHeader eyebrow="Everything you need. Nothing you have to decipher." title="A familiar desktop with a fresh pulse." description="McOS keeps everyday things simple while leaving real Linux power within reach."><Button asChild className="gradient-button"><Link to="/download"><Download className="h-5 w-5" />Download McOS</Link></Button></PageHeader><ContentBlocks blocks={blocks} section="feature" /><section className="glass-panel mt-12 p-8 sm:p-10"><p className="eyebrow">No pressure to activate</p><h2 className="mt-3 text-3xl font-black tracking-tight">Try it first. Make it yours when you are ready.</h2><p className="mt-4 max-w-4xl text-lg leading-8 text-muted-foreground">Without a product key, McOS still opens your files and runs your apps. You will see a small Activate McOS watermark, and personalization, Cloud sync, Dynamic Island customization, and smooth scaling stay locked. That is all.</p></section></div>;
}
