import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { contentQuery } from "@/lib/queries";
import { pageHead } from "@/lib/head";
import { ContentBlocks } from "@/components/ContentBlocks";
import { PageHeader } from "@/components/PageHeader";

export const Route = createFileRoute("/terms")({
  loader: ({ context }) => context.queryClient.ensureQueryData(contentQuery("terms")),
  head: () => pageHead("McOS Terms — Plain-language terms of use", "Read the plain-language terms for using McOS, product keys, installation, cloud storage, and service changes."),
  component: TermsPage,
});
function TermsPage() {
  const { data: blocks } = useSuspenseQuery(contentQuery("terms"));
  return <div className="page-shell"><PageHeader eyebrow="Terms" title="The rules, without the legal maze." description="These terms cover your McOS account, product keys, installation choices, and cloud storage in ordinary language." /><ContentBlocks blocks={blocks} section="section" layout="list" /></div>;
}
