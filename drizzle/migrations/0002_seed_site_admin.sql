-- Site owner admin access. is_admin() matches admin_allowlist against
-- profiles.email (case-insensitive) at check time, so this takes effect
-- for the already-registered account on next sign-in / page load.
INSERT INTO public.admin_allowlist (email)
VALUES ('jayemm327@gmail.com')
ON CONFLICT (email) DO NOTHING;
