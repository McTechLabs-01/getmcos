-- McOS Live wallpapers catalog: one row per wallpaper, served publicly at
-- GET /api/public/wallpapers (published rows, newest first) and managed from
-- the admin Wallpapers tab. Files are hosted on Google Drive
-- (anyone-with-link, folder "McOS Wallpapers") like release ISOs.
-- Idempotent: safe to re-run; seed rows conflict-skip on url.
CREATE TABLE IF NOT EXISTS public.wallpapers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  type text NOT NULL CHECK (type IN ('video', 'image', 'gif')),
  url text NOT NULL CHECK (char_length(url) <= 2048),
  thumb_url text CHECK (thumb_url IS NULL OR char_length(thumb_url) <= 2048),
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS wallpapers_url_key ON public.wallpapers (url);
CREATE INDEX IF NOT EXISTS wallpapers_public_order_idx ON public.wallpapers (is_published, created_at DESC, id);
GRANT SELECT ON public.wallpapers TO anon, authenticated;
GRANT ALL ON public.wallpapers TO service_role;
ALTER TABLE public.wallpapers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone reads published wallpapers" ON public.wallpapers;
CREATE POLICY "Anyone reads published wallpapers" ON public.wallpapers
FOR SELECT TO anon USING (is_published = true);
DROP POLICY IF EXISTS "Signed-in visitors read published wallpapers" ON public.wallpapers;
CREATE POLICY "Signed-in visitors read published wallpapers" ON public.wallpapers
FOR SELECT TO authenticated USING (is_published = true);
DROP TRIGGER IF EXISTS wallpapers_set_updated_at ON public.wallpapers;
CREATE TRIGGER wallpapers_set_updated_at BEFORE UPDATE ON public.wallpapers
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Seed: McOS Winter Wallpaper Pack v2 (3 live MP4s + 10 statics, 1920x1080).
INSERT INTO public.wallpapers (name, type, url, thumb_url, is_published, created_at) VALUES
  ('Santa Hat Ribbon', 'image', 'https://drive.usercontent.google.com/download?id=16zJWmOEj4iuukIDWiczpYVBDHkec4MHL&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1gji1teuGihlBur3KrHY33vVgXsPkYJv0&export=download&confirm=t', true, now() - interval '10 minutes'),
  ('Snow Globe', 'image', 'https://drive.usercontent.google.com/download?id=1OG54xuSUSI8IHTgWkYXR44j4ob7V3_vC&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=172BnFZaOgEbN1wwAu83fmkIf4mJZqweV&export=download&confirm=t', true, now() - interval '11 minutes'),
  ('Christmas Tree', 'image', 'https://drive.usercontent.google.com/download?id=1PXsHW1kVT3hO3o9r5cUO522JSQ-0rMvQ&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1X2rfM_9dfHdLCK4ahOC7PHLPW27vojpM&export=download&confirm=t', true, now() - interval '12 minutes'),
  ('Cozy Cabin Aurora', 'image', 'https://drive.usercontent.google.com/download?id=1MnzTxtTt3Ihkq9pJOlTLNcMhy9zng6Uz&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1hIHDhhd_deUBzI4heXpwS9hLcUtiF448&export=download&confirm=t', true, now() - interval '13 minutes'),
  ('New Year Fireworks', 'image', 'https://drive.usercontent.google.com/download?id=1gJcKRfGyQwIYttvnNz_ckFDVtwzzpQcb&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1i0XGh8fPfJJ7-RUIDkbsiBy0s6igQqSi&export=download&confirm=t', true, now() - interval '14 minutes'),
  ('Aurora Ribbon', 'image', 'https://drive.usercontent.google.com/download?id=1qePzO2C2T4svUgat_kuVo2_CuPrlRjQf&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1ceu-98n44afIuihCXI3f_GGdKNyMu1i4&export=download&confirm=t', true, now() - interval '15 minutes'),
  ('Ice Crystal', 'image', 'https://drive.usercontent.google.com/download?id=1r1l_KSJv8tALV-k7EsIBRLZQi5Y_FJgd&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1Y3Sw4C4n5C4KJ-MSrkkjQL1YcuBSJdRm&export=download&confirm=t', true, now() - interval '16 minutes'),
  ('Candy Cane Gradient', 'image', 'https://drive.usercontent.google.com/download?id=10QTHgHk-6bFBfF0rxEh9pJQlt51pWhN9&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1ks_aiEnEfF3VxFlER6sIwkSz-lIUEyKM&export=download&confirm=t', true, now() - interval '17 minutes'),
  ('Minimal Snow', 'image', 'https://drive.usercontent.google.com/download?id=1-eT5YDOLHMGIryXbEHuJAJi_quM95HVB&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1W0uoWg_XYHLqyIT1eZlLv26gNupIF0I0&export=download&confirm=t', true, now() - interval '18 minutes'),
  ('Ribbon Snow', 'image', 'https://drive.usercontent.google.com/download?id=1jYYA8LpWLnhsQijEIimCjziu5qoyl68j&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=17gjIIbzANWOVUTv5IvagypbBAI4MlmaB&export=download&confirm=t', true, now() - interval '19 minutes'),
  ('Santa Hat Snowfall (Live)', 'video', 'https://drive.usercontent.google.com/download?id=1lAVrYy7fTpSR9GA-M54z4Hv4yLtrYefU&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1gji1teuGihlBur3KrHY33vVgXsPkYJv0&export=download&confirm=t', true, now() - interval '1 minutes'),
  ('Aurora Shimmer (Live)', 'video', 'https://drive.usercontent.google.com/download?id=1GMqUBv2920njKP2AZSgXp3Au2z-hwLHt&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1ceu-98n44afIuihCXI3f_GGdKNyMu1i4&export=download&confirm=t', true, now() - interval '2 minutes'),
  ('Snow Globe (Live)', 'video', 'https://drive.usercontent.google.com/download?id=1nQaZATk9ZzPWcPD__5KjphwFpbUvt0C_&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=172BnFZaOgEbN1wwAu83fmkIf4mJZqweV&export=download&confirm=t', true, now() - interval '3 minutes')
ON CONFLICT (url) DO NOTHING;
