import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Send } from "lucide-react";
import { contentQuery } from "@/lib/queries";
import { pageHead } from "@/lib/head";
import { ContentBlocks } from "@/components/ContentBlocks";
import { PageHeader } from "@/components/PageHeader";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { submitSupportMessage } from "@/lib/support.functions";
import { friendlyError } from "@/lib/format";

export const Route = createFileRoute("/support")({
  loader: ({ context }) => context.queryClient.ensureQueryData(contentQuery("support")),
  head: () => pageHead("McOS Support — Setup, answers, and real help", "Follow McOS installation steps, read friendly troubleshooting answers, and send a message that is stored for a Mc|Tech|Labs administrator."),
  component: SupportPage,
});
function SupportPage() {
  const { data: blocks } = useSuspenseQuery(contentQuery("support"));
  const submit = useServerFn(submitSupportMessage);
  const [form, setForm] = useState({ name: "", email: "", message: "" });
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const mutation = useMutation({ mutationFn: () => submit({ data: { ...form } }), onSuccess: () => { setSent(true); setForm({ name: "", email: "", message: "" }); setError(""); }, onError: (cause) => setError(friendlyError(cause)) });
  return <div className="page-shell"><PageHeader eyebrow="Support" title="Let’s get your PC feeling friendly again." description="Start with the steps and answers below. If you still need help, send a message—it is saved for a Mc|Tech|Labs administrator." /><section><h2 className="mb-6 text-3xl font-black">Getting started</h2><ContentBlocks blocks={blocks} section="step" /></section><section className="mt-14 grid gap-10 lg:grid-cols-2"><div><h2 className="text-3xl font-black">Common questions</h2><Accordion type="single" collapsible className="mt-6">{blocks.filter((block) => block.section === "faq").sort((a,b) => a.sort_order-b.sort_order).map((block) => <AccordionItem key={block.id} value={block.id} className="glass-subtle mb-3 border px-5"><AccordionTrigger className="py-5 text-left text-lg font-bold">{block.title}</AccordionTrigger><AccordionContent className="pb-5 text-base leading-7 text-muted-foreground">{block.body}</AccordionContent></AccordionItem>)}</Accordion></div><div><h2 className="text-3xl font-black">Troubleshooting basics</h2><div className="mt-6"><ContentBlocks blocks={blocks} section="troubleshooting" layout="list" /></div></div></section><section id="contact" className="glass-panel mx-auto mt-14 max-w-3xl p-7 sm:p-10"><h2 className="text-3xl font-black">Send a message</h2><p className="mt-3 text-lg text-muted-foreground">Your message is stored privately for an administrator. Email delivery is not configured, so keep your email address accurate for a reply.</p>{sent ? <div className="mt-6 rounded-2xl border border-success bg-success/10 p-5 text-lg" role="status">Your message was saved. An administrator can now read it in the admin area.</div> : null}<form className="mt-7 space-y-5" onSubmit={(event) => { event.preventDefault(); setError(""); setSent(false); if (form.name.trim().length < 2 || !/^\S+@\S+\.\S+$/.test(form.email) || form.message.trim().length < 10) { setError("Enter your name, a valid email address, and at least 10 characters about the problem."); return; } mutation.mutate(); }}><div><label className="form-label" htmlFor="support-name">Your name</label><input id="support-name" className="form-input" value={form.name} onChange={(e) => setForm({...form,name:e.target.value})} maxLength={100} autoComplete="name" required /></div><div><label className="form-label" htmlFor="support-email">Your email address</label><input id="support-email" type="email" className="form-input" value={form.email} onChange={(e) => setForm({...form,email:e.target.value})} maxLength={255} autoComplete="email" required /></div><div><label className="form-label" htmlFor="support-message">What happened?</label><textarea id="support-message" className="form-input min-h-40" value={form.message} onChange={(e) => setForm({...form,message:e.target.value})} maxLength={4000} required /><p className="mt-2 text-sm text-muted-foreground">Include your PC model, McOS version, and any message on screen.</p></div>{error ? <p className="form-error" role="alert">{error}</p> : null}<Button type="submit" className="gradient-button" disabled={mutation.isPending}>{mutation.isPending ? "Saving your message…" : <><Send className="h-5 w-5" />Save and send to Support</>}</Button></form></section></div>;
}
