-- McOS 1.19.0 on the Download page (Jack-directed, 2026-12-19).
-- ISO hosted on Google Drive (anyone-with-link direct download);
-- sha256/size verified against the built ISO before publishing.
INSERT INTO public.releases (version, notes, iso_url, iso_sha256, iso_size_bytes, is_published)
VALUES (
  '1.19.0',
  'GPU speed + AI Performance Booster, Recovery/FydeOS fixes, Wi-Fi auto-connect, sound fix. Plus battery popup/saver, on-screen keyboard, tablet mode, account stay-logged-in, and the new pick-your-os boot menu.',
  'https://drive.usercontent.google.com/download?id=1J1ah-rual3pS7Y7MmlkPhWdKeLnGeYwj&export=download&confirm=t',
  'c0e32bdb7c8a9a8db9ca7b0260e33e90c527dcb713f450e4832f3511772249f6',
  1102970880,
  true
)
ON CONFLICT (version) DO UPDATE SET
  notes = EXCLUDED.notes,
  iso_url = EXCLUDED.iso_url,
  iso_sha256 = EXCLUDED.iso_sha256,
  iso_size_bytes = EXCLUDED.iso_size_bytes,
  is_published = true;
