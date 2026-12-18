CREATE TYPE public.app_role AS ENUM ('admin', 'user');

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  display_name text NOT NULL,
  avatar_path text,
  plan text NOT NULL DEFAULT 'Free',
  storage_quota_bytes bigint NOT NULL DEFAULT 5368709120 CHECK (storage_quota_bytes >= 0),
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (display_name, avatar_path, updated_at) ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
CREATE INDEX user_roles_user_id_idx ON public.user_roles (user_id);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.admin_allowlist (
  email text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.admin_allowlist TO authenticated;
GRANT ALL ON public.admin_allowlist TO service_role;
ALTER TABLE public.admin_allowlist ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_admin(_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'admin')
    OR EXISTS (
      SELECT 1 FROM public.admin_allowlist a
      JOIN public.profiles p ON lower(p.email) = lower(a.email)
      WHERE p.id = _user_id
    );
$$;
REVOKE EXECUTE ON FUNCTION public.is_admin(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO authenticated, service_role;

CREATE POLICY "Users read their own profile and admins read profiles" ON public.profiles
FOR SELECT TO authenticated USING (id = (select auth.uid()) OR (select public.is_admin((select auth.uid()))));
CREATE POLICY "Users update their own profile" ON public.profiles
FOR UPDATE TO authenticated USING (id = (select auth.uid())) WITH CHECK (id = (select auth.uid()));
CREATE POLICY "Users read their roles and admins read roles" ON public.user_roles
FOR SELECT TO authenticated USING (user_id = (select auth.uid()) OR (select public.is_admin((select auth.uid()))));
CREATE POLICY "Admins read the admin allowlist" ON public.admin_allowlist
FOR SELECT TO authenticated USING ((select public.is_admin((select auth.uid()))));

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name)
  VALUES (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), split_part(new.email, '@', 1), 'McOS user')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN new;
END;
$$;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sync_user_email()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  UPDATE public.profiles SET email = new.email, updated_at = now() WHERE id = new.id;
  RETURN new;
END;
$$;
CREATE TRIGGER on_auth_user_email_updated AFTER UPDATE OF email ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.sync_user_email();
REVOKE EXECUTE ON FUNCTION public.sync_user_email() FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public
AS $$
BEGIN
  new.updated_at = now();
  RETURN new;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM public, anon, authenticated;
CREATE TRIGGER profiles_set_updated_at BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.site_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page text NOT NULL,
  section text NOT NULL,
  title text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  icon text NOT NULL DEFAULT 'Sparkles',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX site_content_page_order_idx ON public.site_content (page, sort_order, created_at);
GRANT SELECT ON public.site_content TO anon, authenticated;
GRANT ALL ON public.site_content TO service_role;
ALTER TABLE public.site_content ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads public site content" ON public.site_content
FOR SELECT TO anon USING (true);
CREATE POLICY "Signed-in visitors read public site content" ON public.site_content
FOR SELECT TO authenticated USING (true);
CREATE TRIGGER site_content_set_updated_at BEFORE UPDATE ON public.site_content
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version text NOT NULL UNIQUE,
  notes text NOT NULL DEFAULT '',
  released_at timestamptz NOT NULL DEFAULT now(),
  iso_url text,
  iso_sha256 text,
  iso_size_bytes bigint CHECK (iso_size_bytes IS NULL OR iso_size_bytes >= 0),
  iso_storage_path text,
  usb_url text,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX releases_public_order_idx ON public.releases (is_published, released_at DESC, id);
GRANT SELECT ON public.releases TO anon, authenticated;
GRANT ALL ON public.releases TO service_role;
ALTER TABLE public.releases ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads published releases" ON public.releases
FOR SELECT TO anon USING (is_published = true);
CREATE POLICY "Signed-in visitors read published releases" ON public.releases
FOR SELECT TO authenticated USING (is_published = true);
CREATE TRIGGER releases_set_updated_at BEFORE UPDATE ON public.releases
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_name text NOT NULL,
  model text NOT NULL DEFAULT 'Unknown PC',
  mcos_version text NOT NULL DEFAULT 'Unknown',
  fingerprint text NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, fingerprint)
);
CREATE INDEX devices_user_seen_idx ON public.devices (user_id, last_seen_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.devices TO authenticated;
GRANT ALL ON public.devices TO service_role;
ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage only their devices" ON public.devices
FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE TRIGGER devices_set_updated_at BEFORE UPDATE ON public.devices
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.product_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  release_id uuid REFERENCES public.releases(id) ON DELETE CASCADE,
  key_hash text NOT NULL UNIQUE,
  key_ciphertext text NOT NULL,
  last_group text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  device_limit integer NOT NULL DEFAULT 3 CHECK (device_limit > 0 AND device_limit <= 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE INDEX product_keys_user_created_idx ON public.product_keys (user_id, created_at DESC);
CREATE INDEX product_keys_release_id_idx ON public.product_keys (release_id);
GRANT SELECT (id, user_id, release_id, last_group, status, device_limit, created_at, revoked_at) ON public.product_keys TO authenticated;
GRANT ALL ON public.product_keys TO service_role;
ALTER TABLE public.product_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read only their key summaries" ON public.product_keys
FOR SELECT TO authenticated USING (user_id = (select auth.uid()) OR (select public.is_admin((select auth.uid()))));

CREATE TABLE public.activations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  key_id uuid NOT NULL REFERENCES public.product_keys(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  UNIQUE (key_id, device_id)
);
CREATE INDEX activations_user_idx ON public.activations (user_id, created_at DESC);
CREATE INDEX activations_key_active_idx ON public.activations (key_id, revoked_at);
CREATE INDEX activations_device_id_idx ON public.activations (device_id);
GRANT SELECT ON public.activations TO authenticated;
GRANT UPDATE (revoked_at) ON public.activations TO authenticated;
GRANT ALL ON public.activations TO service_role;
ALTER TABLE public.activations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read their activations" ON public.activations
FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Users deactivate their devices" ON public.activations
FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.activation_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  key_id uuid NOT NULL REFERENCES public.product_keys(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activation_tokens_device_idx ON public.activation_tokens (device_id, revoked_at);
CREATE INDEX activation_tokens_key_idx ON public.activation_tokens (key_id);
CREATE INDEX activation_tokens_user_idx ON public.activation_tokens (user_id);
GRANT ALL ON public.activation_tokens TO service_role;
ALTER TABLE public.activation_tokens ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.cloud_folders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  path text NOT NULL,
  name text NOT NULL,
  parent_path text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, path)
);
CREATE INDEX cloud_folders_user_parent_idx ON public.cloud_folders (user_id, parent_path, name);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cloud_folders TO authenticated;
GRANT ALL ON public.cloud_folders TO service_role;
ALTER TABLE public.cloud_folders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage only their folders" ON public.cloud_folders
FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.cloud_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  path text NOT NULL,
  name text NOT NULL,
  folder_path text NOT NULL DEFAULT '',
  storage_path text NOT NULL UNIQUE,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  mime_type text NOT NULL DEFAULT 'application/octet-stream',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, path)
);
CREATE INDEX cloud_files_user_folder_idx ON public.cloud_files (user_id, folder_path, name);
CREATE INDEX cloud_files_user_updated_idx ON public.cloud_files (user_id, updated_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cloud_files TO authenticated;
GRANT ALL ON public.cloud_files TO service_role;
ALTER TABLE public.cloud_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage only their cloud files" ON public.cloud_files
FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE TRIGGER cloud_files_set_updated_at BEFORE UPDATE ON public.cloud_files
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.settings_backups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  blob jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, device_id)
);
CREATE INDEX settings_backups_user_idx ON public.settings_backups (user_id, updated_at DESC);
CREATE INDEX settings_backups_device_idx ON public.settings_backups (device_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.settings_backups TO authenticated;
GRANT ALL ON public.settings_backups TO service_role;
ALTER TABLE public.settings_backups ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage only their settings backups" ON public.settings_backups
FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE TRIGGER settings_backups_set_updated_at BEFORE UPDATE ON public.settings_backups
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'resolved')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_messages_created_idx ON public.support_messages (created_at DESC);
GRANT SELECT ON public.support_messages TO authenticated;
GRANT UPDATE (status) ON public.support_messages TO authenticated;
GRANT ALL ON public.support_messages TO service_role;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read support messages" ON public.support_messages
FOR SELECT TO authenticated USING ((select public.is_admin((select auth.uid()))));
CREATE POLICY "Admins resolve support messages" ON public.support_messages
FOR UPDATE TO authenticated USING ((select public.is_admin((select auth.uid())))) WITH CHECK ((select public.is_admin((select auth.uid()))));

CREATE TABLE public.download_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  key_id uuid NOT NULL REFERENCES public.product_keys(id) ON DELETE CASCADE,
  release_id uuid NOT NULL REFERENCES public.releases(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX download_events_user_idx ON public.download_events (user_id, created_at DESC);
CREATE INDEX download_events_release_idx ON public.download_events (release_id, created_at DESC);
CREATE INDEX download_events_key_idx ON public.download_events (key_id);
GRANT SELECT ON public.download_events TO authenticated;
GRANT ALL ON public.download_events TO service_role;
ALTER TABLE public.download_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read their download history and admins read all" ON public.download_events
FOR SELECT TO authenticated USING (user_id = (select auth.uid()) OR (select public.is_admin((select auth.uid()))));

CREATE POLICY "Users read their avatars" ON storage.objects
FOR SELECT TO authenticated USING (bucket_id = 'avatars' AND ((storage.foldername(name))[1] = (select auth.uid())::text OR (select public.is_admin((select auth.uid())))));
CREATE POLICY "Users upload their avatars" ON storage.objects
FOR INSERT TO authenticated WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "Users update their avatars" ON storage.objects
FOR UPDATE TO authenticated USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (select auth.uid())::text) WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "Users delete their avatars" ON storage.objects
FOR DELETE TO authenticated USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (select auth.uid())::text);

CREATE POLICY "Users read their cloud objects" ON storage.objects
FOR SELECT TO authenticated USING (bucket_id = 'cloud-files' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "Users upload their cloud objects" ON storage.objects
FOR INSERT TO authenticated WITH CHECK (bucket_id = 'cloud-files' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "Users update their cloud objects" ON storage.objects
FOR UPDATE TO authenticated USING (bucket_id = 'cloud-files' AND (storage.foldername(name))[1] = (select auth.uid())::text) WITH CHECK (bucket_id = 'cloud-files' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "Users delete their cloud objects" ON storage.objects
FOR DELETE TO authenticated USING (bucket_id = 'cloud-files' AND (storage.foldername(name))[1] = (select auth.uid())::text);

CREATE POLICY "Admins read release objects" ON storage.objects
FOR SELECT TO authenticated USING (bucket_id = 'mcos-releases' AND (select public.is_admin((select auth.uid()))));
CREATE POLICY "Admins upload release objects" ON storage.objects
FOR INSERT TO authenticated WITH CHECK (bucket_id = 'mcos-releases' AND (select public.is_admin((select auth.uid()))));
CREATE POLICY "Admins update release objects" ON storage.objects
FOR UPDATE TO authenticated USING (bucket_id = 'mcos-releases' AND (select public.is_admin((select auth.uid())))) WITH CHECK (bucket_id = 'mcos-releases' AND (select public.is_admin((select auth.uid()))));
CREATE POLICY "Admins delete release objects" ON storage.objects
FOR DELETE TO authenticated USING (bucket_id = 'mcos-releases' AND (select public.is_admin((select auth.uid()))));

INSERT INTO public.site_content (page, section, title, body, icon, sort_order) VALUES
('home', 'hero', 'A fresh start for the computer you already have.', 'McOS is the OS for old people, and old PCs that kids have and hate. Friendly, fast, Windows-familiar, and built on Linux.', 'Sparkles', 0),
('home', 'highlight', 'Fast on old PCs', 'A lightweight system that respects slow processors, small disks, and limited memory.', 'Gauge', 1),
('home', 'highlight', 'Friendly and familiar', 'Clear words, a familiar desktop, and helpful recovery tools make everyday computing less intimidating.', 'Smile', 2),
('home', 'highlight', 'Your stuff, backed up', 'McOS Cloud keeps your files, settings, and personal touches ready for a new PC.', 'Cloud', 3),
('home', 'why', 'Made for people, not specifications.', 'McOS gives older computers a useful second life without asking their owners to become computer experts. It starts quickly, explains itself plainly, and keeps the terminal available whenever you want it.', 'Heart', 0),
('features', 'feature', 'Vector UI + Dynamic Island', 'Crisp interface graphics stay sharp at any size, while the Dynamic Island puts useful information within easy reach.', 'Waves', 1),
('features', 'feature', 'A little color at startup', 'The flowing McOS gradient makes booting your PC feel welcoming instead of technical.', 'Rainbow', 2),
('features', 'feature', 'Keep Windows, FydeOS, or ChromeOS', 'Dual-boot support lets McOS live alongside the system you already know. You choose which one starts.', 'Copy', 3),
('features', 'feature', 'A Recovery environment', 'Friendly recovery tools help you repair an installation or get back to a working system.', 'LifeBuoy', 4),
('features', 'feature', 'Linux apps and a real terminal', 'Install familiar Linux applications and use the real terminal and apt whenever you want more control.', 'Terminal', 5),
('features', 'feature', 'McOS Cloud backup', 'Back up files, settings, wallpaper, and personalization, then restore them on another McOS PC.', 'Cloud', 6),
('features', 'feature', 'Friendly activation', 'Use McOS without a key, or activate to unlock personalization, Cloud sync, Dynamic Island customization, and smooth scaling. Your files always stay yours.', 'KeyRound', 7),
('features', 'feature', 'Updates with rollback', 'Install improvements and return to the previous version when an update does not suit your PC.', 'History', 8),
('features', 'feature', 'McOS USB Maker', 'Turn a USB stick into a McOS installer with a guided tool and clear steps.', 'Usb', 9),
('features', 'feature', 'Weak hardware welcome', 'McOS is designed for 64-bit PCs with as little as 2 GB RAM and a 16 GB disk.', 'Gauge', 10),
('security', 'section', 'One secure account', 'The same account works on this website and during McOS setup. Email verification and secure password recovery are built in.', 'ShieldCheck', 1),
('security', 'section', 'Private cloud storage', 'Your cloud files are scoped to your account, transferred over HTTPS, and stored on encrypted platform storage.', 'LockKeyhole', 2),
('security', 'section', 'Verify every download', 'Each published release can include its SHA-256 checksum so you can confirm that your ISO is exactly the file Mc|Tech|Labs published.', 'FileCheck2', 3),
('security', 'section', 'Product-key activation', 'Keys are generated securely, stored encrypted, and checked against a limited number of devices. Revoked access never blocks your personal files.', 'KeyRound', 4),
('security', 'section', 'No ads. No tracking.', 'McOS does not sell your attention. Your files belong to you, and private account data is never offered to advertisers.', 'EyeOff', 5),
('security', 'section', 'Report a problem', 'Use the Support form to tell Mc|Tech|Labs about a security concern. Include what happened and which McOS version you use.', 'MessageSquareWarning', 6),
('cloud', 'explainer', 'Files, ready when you need them', 'Upload documents, photos, and folders from your account or sync them directly from McOS.', 'Folder', 1),
('cloud', 'explainer', 'Settings and personalization', 'McOS stores device settings backups separately so a new PC can feel like your PC.', 'Settings2', 2),
('cloud', 'explainer', '5 GB to start', 'Every account includes 5 GB. An administrator can adjust your storage plan when you need more room.', 'Database', 3),
('cloud', 'explainer', 'Restore on a new PC', 'Sign in during McOS setup, register the PC, and restore a settings backup from one of your existing devices.', 'MonitorDown', 4),
('download', 'requirements', 'Weak PCs are welcome', 'You need a 64-bit processor, 2 GB RAM, and 16 GB of available disk space. A USB stick and an internet connection make installation easier.', 'MonitorCheck', 1),
('download', 'activation', 'A key when you are ready', 'You can try McOS without activating. Your personal key unlocks personalization, Cloud sync, Dynamic Island customization, and smooth scaling on up to 3 devices by default.', 'KeyRound', 2),
('support', 'step', 'Download McOS', 'Open Download, sign in for your personal signed copy, and verify the SHA-256 checksum when one is published.', 'Download', 1),
('support', 'step', 'Make a USB installer', 'Use McOS USB Maker and follow its instructions. Back up anything already on the USB stick first.', 'Usb', 2),
('support', 'step', 'Install McOS', 'Start your PC from the USB stick, choose whether to dual-boot, and follow the friendly setup screens.', 'MonitorDown', 3),
('support', 'step', 'Activate when ready', 'Enter your product key during setup or later. Choosing “I don’t have a product key” still lets you use McOS.', 'KeyRound', 4),
('support', 'faq', 'Can I use McOS without a product key?', 'Yes. McOS continues to work with an Activate McOS watermark. Personalization, Cloud sync, Dynamic Island customization, and smooth scaling remain locked until activation.', 'CircleHelp', 1),
('support', 'faq', 'Will activation ever lock my files?', 'No. A revoked key or an expired activation check only returns McOS to the friendly unactivated state. Your files stay available.', 'CircleHelp', 2),
('support', 'faq', 'Can I keep Windows?', 'Yes. McOS supports dual-boot alongside Windows, FydeOS, and ChromeOS. Back up important files before changing disk partitions.', 'CircleHelp', 3),
('support', 'faq', 'How much cloud storage do I get?', 'Every account starts with 5 GB. Your Cloud Files page shows exactly how much you have used.', 'CircleHelp', 4),
('support', 'faq', 'How do I verify my ISO?', 'Compare the SHA-256 value shown on Download with the checksum of the file you received. If they differ, delete the file and download it again.', 'CircleHelp', 5),
('support', 'faq', 'What if my PC will not start McOS?', 'Restart with the USB installer attached and open Recovery. You can also send the Support form your PC model, McOS version, and what you see on screen.', 'CircleHelp', 6),
('support', 'troubleshooting', 'Start with the basics', 'Restart the PC, reconnect the USB stick, and check that your installation file matches its published checksum.', 'Wrench', 1),
('support', 'troubleshooting', 'Tell us what you see', 'A photo of the message, your PC model, and your McOS version make troubleshooting much easier.', 'Camera', 2),
('privacy', 'section', 'Your account', 'We store the email, display name, and settings needed to provide your McOS account. You can change your display name and avatar or delete your account from Settings.', 'UserRound', 1),
('privacy', 'section', 'Your files', 'Cloud files and settings backups are private to your account. We do not use them for advertising or tracking.', 'FolderLock', 2),
('privacy', 'section', 'Downloads and activation', 'We record which release you download and which devices you activate so we can provide keys, device limits, and support.', 'Download', 3),
('privacy', 'section', 'Support messages', 'When you contact us, we store the name, email address, and message you submit so an administrator can respond.', 'MessagesSquare', 4),
('privacy', 'section', 'Your choices', 'You can download your cloud files, remove devices, deactivate devices, and delete your account. Account deletion removes your cloud files, devices, keys, and profile.', 'SlidersHorizontal', 5),
('terms', 'section', 'Using McOS', 'Use McOS and this website lawfully. Keep your account credentials and product keys private, and do not attempt to access another person’s data.', 'BookOpenCheck', 1),
('terms', 'section', 'Product keys', 'A key may activate the number of devices shown with that key. Mc|Tech|Labs may revoke keys issued in error or used abusively without blocking access to your files.', 'KeyRound', 2),
('terms', 'section', 'Installing an operating system', 'Back up important data before installing McOS, changing partitions, or replacing another operating system. You are responsible for choosing the correct disk and installation options.', 'HardDrive', 3),
('terms', 'section', 'Cloud storage', 'Keep another copy of important files. Storage quotas and plans may change, but we will not use your private files for advertising.', 'Cloud', 4),
('terms', 'section', 'Contact and changes', 'These plain-language terms can be updated by Mc|Tech|Labs. Continued use after a change means you accept the updated terms.', 'FilePenLine', 5);
