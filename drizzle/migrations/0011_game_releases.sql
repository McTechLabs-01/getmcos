-- Ribbon City AAA game patch line: separate from McOS releases /linux feed.
-- Served publicly at GET /api/public/game/manifest (+ /releases, /manifest.txt),
-- managed from admin Game Patches tab. Idempotent.
CREATE TABLE IF NOT EXISTS public.game_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game text NOT NULL DEFAULT 'ribbon-city' CHECK (char_length(game) BETWEEN 1 AND 80),
  version text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 80),
  channel text NOT NULL DEFAULT 'stable' CHECK (channel IN ('stable','preview')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 8000),
  mcapp_url text CHECK (mcapp_url IS NULL OR char_length(mcapp_url) <= 2048),
  exe_url text CHECK (exe_url IS NULL OR char_length(exe_url) <= 2048),
  deb_url text CHECK (deb_url IS NULL OR char_length(deb_url) <= 2048),
  sha256 text CHECK (sha256 IS NULL OR char_length(sha256) <= 128),
  size_bytes bigint CHECK (size_bytes IS NULL OR size_bytes >= 0),
  mandatory boolean NOT NULL DEFAULT false,
  is_published boolean NOT NULL DEFAULT false,
  released_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS game_releases_game_version_channel_key
  ON public.game_releases (game, version, channel);
CREATE INDEX IF NOT EXISTS game_releases_public_order_idx
  ON public.game_releases (game, channel, is_published, released_at DESC, id);
GRANT SELECT ON public.game_releases TO anon, authenticated;
GRANT ALL ON public.game_releases TO service_role;
ALTER TABLE public.game_releases ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone reads published game releases" ON public.game_releases;
CREATE POLICY "Anyone reads published game releases" ON public.game_releases
FOR SELECT TO anon USING (is_published = true);
DROP POLICY IF EXISTS "Signed-in visitors read published game releases" ON public.game_releases;
CREATE POLICY "Signed-in visitors read published game releases" ON public.game_releases
FOR SELECT TO authenticated USING (is_published = true);
DROP TRIGGER IF EXISTS game_releases_set_updated_at ON public.game_releases;
CREATE TRIGGER game_releases_set_updated_at BEFORE UPDATE ON public.game_releases
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
INSERT INTO public.game_releases (game, version, channel, notes, is_published)
VALUES ('ribbon-city','0.1.0','stable','Ribbon City AAA 0.1.0 - first patch server test. Open-world city chapter one coming soon.', true)
ON CONFLICT (game, version, channel) DO NOTHING;
