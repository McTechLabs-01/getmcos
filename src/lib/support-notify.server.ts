// Email notification for new McOS support requests (website form + McOS Home).
//
// Provider: Resend's HTTP API, gated on env vars so the site works with or
// without it configured:
//   RESEND_API_KEY      required to actually send (re_... key from resend.com)
//   SUPPORT_EMAIL_FROM  optional sender, e.g. "McOS Support <support@yourdomain>"
//                       Defaults to Resend's test sender onboarding@resend.dev,
//                       which can only deliver to the Resend account owner's
//                       address until a sending domain is verified in Resend.
//   SUPPORT_NOTIFY_TO   optional comma-separated override of the recipients.
//
// Without RESEND_API_KEY nothing is sent and the returned status says so; the
// caller stores that status on the support_messages row (notification_status)
// so it is visible later instead of silently lost. This function never throws:
// a failed notification must never fail the support request itself.

export interface SupportNotification {
  source: "website" | "McOS Home";
  name: string;
  email: string;
  subject?: string;
  message: string;
  diagnostics?: string;
  id?: string;
}

const DEFAULT_RECIPIENTS = ["jayemm327@gmail.com", "mciscool@muse.ai"];
const ADMIN_URL = "https://getmcos.lovable.app/admin";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function recipients(): string[] {
  const override = process.env["SUPPORT_NOTIFY_TO"]?.trim();
  if (!override) return DEFAULT_RECIPIENTS;
  const list = override
    .split(",")
    .map((entry: string) => entry.trim())
    .filter((entry: string) => entry.includes("@"));
  return list.length > 0 ? list : DEFAULT_RECIPIENTS;
}

/**
 * Send the notification email. Returns a short status string suitable for
 * storing on the support row: "sent", "partial:sent=...;failed=...",
 * "skipped_no_provider", or "failed:<reason>".
 */
export async function notifySupportRequest(note: SupportNotification): Promise<string> {
  const apiKey = process.env["RESEND_API_KEY"]?.trim();
  if (!apiKey) return "skipped_no_provider";

  const from = process.env["SUPPORT_EMAIL_FROM"]?.trim() || "McOS Support <onboarding@resend.dev>";
  const subjectLine = note.subject?.trim()
    ? `New McOS support request: ${note.subject.trim()}`
    : "New McOS support request";
  const diagnosticsSummary = note.diagnostics?.trim()
    ? note.diagnostics.trim().slice(0, 2000)
    : null;

  const text = [
    `New support request via ${note.source}.`,
    "",
    `From: ${note.name} <${note.email}>`,
    ...(note.subject?.trim() ? [`Subject: ${note.subject.trim()}`] : []),
    ...(note.id ? [`Request ID: ${note.id}`] : []),
    "",
    note.message,
    ...(diagnosticsSummary ? ["", "--- Diagnostics (summary) ---", diagnosticsSummary] : []),
    "",
    `Read and answer it in the Admin panel: ${ADMIN_URL}`,
    "Replying to this email goes to the requester.",
  ].join("\n");

  const html = [
    `<p>New support request via <strong>${escapeHtml(note.source)}</strong>.</p>`,
    `<p><strong>From:</strong> ${escapeHtml(note.name)} &lt;${escapeHtml(note.email)}&gt;`,
    ...(note.subject?.trim()
      ? [`<br><strong>Subject:</strong> ${escapeHtml(note.subject.trim())}`]
      : []),
    ...(note.id ? [`<br><strong>Request ID:</strong> ${escapeHtml(note.id)}`] : []),
    "</p>",
    `<p style="white-space:pre-wrap">${escapeHtml(note.message)}</p>`,
    ...(diagnosticsSummary
      ? [
          "<p><strong>Diagnostics (summary)</strong></p>",
          `<pre style="white-space:pre-wrap">${escapeHtml(diagnosticsSummary)}</pre>`,
        ]
      : []),
    `<p><a href="${ADMIN_URL}">Read and answer it in the Admin panel</a>. Replying to this email goes to the requester.</p>`,
  ].join("\n");

  // Send to each recipient separately: Resend's test sender rejects the
  // whole request if ANY recipient is not the account owner, so one combined
  // send would lose Jack's copy whenever another recipient is rejected.
  const sent: string[] = [];
  const failed: string[] = [];
  for (const to of recipients()) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [to],
          reply_to: note.email,
          subject: subjectLine,
          text,
          html,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        const detail = (await response.text().catch(() => "")).slice(0, 150);
        failed.push(`${to}:resend_${response.status}${detail ? `:${detail}` : ""}`);
      } else {
        sent.push(to);
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : "unknown";
      failed.push(`${to}:${reason}`);
    }
  }
  if (failed.length === 0) return "sent";
  if (sent.length === 0) return `failed:${failed.join("; ")}`.slice(0, 500);
  return `partial:sent=${sent.join(",")};failed=${failed.join("; ")}`.slice(0, 500);
}

/**
 * Store the notification outcome on the support row. Best-effort: if the
 * notification_status column has not been migrated yet, the update error is
 * ignored and the status is still returned to the caller.
 */
export async function recordNotificationStatus(
  // Structural subset of the Supabase service-role client used by callers.
  admin: {
    from: (table: string) => {
      update: (values: Record<string, unknown>) => {
        eq: (column: string, value: string) => PromiseLike<{ error: unknown }>;
      };
    };
  },
  id: string | undefined,
  status: string,
): Promise<void> {
  if (!id) return;
  try {
    await admin.from("support_messages").update({ notification_status: status }).eq("id", id);
  } catch {
    // Column may not exist yet; never let bookkeeping break support.
  }
}
