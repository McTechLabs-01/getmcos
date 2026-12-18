import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { contentQuery } from "@/lib/queries";
import { pageHead } from "@/lib/head";
import { ContentBlocks } from "@/components/ContentBlocks";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/security")({
  loader: ({ context }) => context.queryClient.ensureQueryData(contentQuery("security")),
  head: () => pageHead("McOS Security — Your account and files stay yours", "Learn about McOS account security, private cloud storage, SHA-256 download verification, product keys, privacy, and reporting a problem."),
  component: SecurityPage,
});

function SecurityPage() {
  const { data: blocks } = useSuspenseQuery(contentQuery("security"));
  return <div className="page-shell"><PageHeader eyebrow="Security without scare tactics" title="Your PC. Your files. Your choice." description="McOS uses clear protections you can understand, from verified downloads to private cloud storage. Nothing is hidden behind technical language." /><ContentBlocks blocks={blocks} section="section" layout="list" /><div className="glass-panel mt-12 flex flex-col gap-6 p-8 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-2xl font-bold">Need to tell us about a problem?</h2><p className="mt-2 text-lg text-muted-foreground">Send the details through our support form. An administrator can read and respond to every saved message.</p></div><Button asChild className="gradient-button shrink-0"><Link to="/support">Contact Support<ArrowRight className="h-5 w-5" /></Link></Button></div></div>;
}
