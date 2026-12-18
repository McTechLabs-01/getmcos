import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { contentQuery } from "@/lib/queries";
import { pageHead } from "@/lib/head";
import { ContentBlocks } from "@/components/ContentBlocks";
import { PageHeader } from "@/components/PageHeader";

export const Route = createFileRoute("/privacy")({
  loader: ({ context }) => context.queryClient.ensureQueryData(contentQuery("privacy")),
  head: () => pageHead("McOS Privacy — Plain-language data choices", "Read what information McOS stores for accounts, cloud files, downloads, activation, and support, plus the choices you control."),
  component: PrivacyPage,
});
function PrivacyPage() {
  const { data: blocks } = useSuspenseQuery(contentQuery("privacy"));
  return <div className="page-shell"><PageHeader eyebrow="Privacy" title="No ads. No tracking. Your files are yours." description="This plain-language policy explains what McOS stores to provide your account and what you can change or delete." /><ContentBlocks blocks={blocks} section="section" layout="list" /></div>;
}
