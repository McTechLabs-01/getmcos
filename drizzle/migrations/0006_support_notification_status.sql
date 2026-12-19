-- Track whether the support-request email notification was sent.
-- Values: 'sent', 'skipped_no_provider' (RESEND_API_KEY not configured),
-- or 'failed:<reason>'. Nullable so existing rows stay valid.
ALTER TABLE public.support_messages
  ADD COLUMN IF NOT EXISTS notification_status text;
