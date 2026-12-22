-- McOS Live seasonal wallpapers: add a nullable season tag to the catalog
-- (migration 0008) so the app can group/filter by season, tag the existing
-- winter pack, and seed the spring/summer/fall/halloween/valentine/new-year
-- pack. Files are hosted on Google Drive (anyone-with-link, folder
-- "McOS Wallpapers") like the winter pack. Idempotent: safe to re-run;
-- seed rows conflict-skip on url (only filling a missing season).
ALTER TABLE public.wallpapers ADD COLUMN IF NOT EXISTS season text;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'wallpapers_season_check'
  ) THEN
    ALTER TABLE public.wallpapers ADD CONSTRAINT wallpapers_season_check
      CHECK (season IS NULL OR season IN
        ('winter', 'christmas', 'newyear', 'spring', 'summer', 'fall',
         'halloween', 'valentine'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS wallpapers_season_idx
  ON public.wallpapers (season, is_published, created_at DESC);

-- Tag the existing winter pack (live variants match their statics).
UPDATE public.wallpapers SET season = 'christmas'
WHERE name IN ('Santa Hat Ribbon', 'Christmas Tree', 'Candy Cane Gradient',
               'Santa Hat Snowfall (Live)')
  AND season IS DISTINCT FROM 'christmas';
UPDATE public.wallpapers SET season = 'newyear'
WHERE name IN ('New Year Fireworks')
  AND season IS DISTINCT FROM 'newyear';
UPDATE public.wallpapers SET season = 'winter'
WHERE name IN ('Snow Globe', 'Cozy Cabin Aurora', 'Aurora Ribbon',
               'Ice Crystal', 'Minimal Snow', 'Ribbon Snow',
               'Aurora Shimmer (Live)', 'Snow Globe (Live)')
  AND season IS DISTINCT FROM 'winter';

-- Seed: seasonal pack (6 live MP4s + 10 statics, 1920x1080, thumbs 640x360).
INSERT INTO public.wallpapers (name, type, url, thumb_url, season, is_published, created_at) VALUES
  ('New Year Fireworks Live', 'video', 'https://drive.usercontent.google.com/download?id=1TcJa7DD42qdQJfYMD8lbiC1EBoSYfNiT&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1i0XGh8fPfJJ7-RUIDkbsiBy0s6igQqSi&export=download&confirm=t', 'newyear', true, now() - interval '1 minutes'),
  ('Spring Petals Live', 'video', 'https://drive.usercontent.google.com/download?id=1XkUIZisPyUorM0avOKxho9-73D6vi8lS&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1BZillPOGl50ZnOED9i56Z1Sv6_H2oBBc&export=download&confirm=t', 'spring', true, now() - interval '2 minutes'),
  ('Summer Sparkle Live', 'video', 'https://drive.usercontent.google.com/download?id=12FlCBGxE6zeyjWsbw6MxMBwunTNL55ZY&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=196hVBbdiR7Eu-lF1Xt7rtIQ4jYl66P7U&export=download&confirm=t', 'summer', true, now() - interval '3 minutes'),
  ('Falling Leaves Live', 'video', 'https://drive.usercontent.google.com/download?id=16eYsohY6Xqw9UpH3fBwl0yVyCcAIY8Ox&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=14hLg8ZNiLtjt0eSiA0BNBUOAKQX1971s&export=download&confirm=t', 'fall', true, now() - interval '4 minutes'),
  ('Halloween Bats Live', 'video', 'https://drive.usercontent.google.com/download?id=12arR2Rc69dJhndTKAwDzfZPBeyRrGBdZ&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=18ceczMAtiFw-WWYE6AYcuzc8Lh6BRho5&export=download&confirm=t', 'halloween', true, now() - interval '5 minutes'),
  ('Floating Hearts Live', 'video', 'https://drive.usercontent.google.com/download?id=11rdIIx13jSNGDbLu6Wfv5yP5jSpRPvzt&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1GXs2QSqaY6C2Yc5ANJUTsceICxsheMu7&export=download&confirm=t', 'valentine', true, now() - interval '6 minutes'),
  ('Spring Blossom', 'image', 'https://drive.usercontent.google.com/download?id=1afn-GB8EKqg_53UIooKrCNKbgGK-dFLa&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1BZillPOGl50ZnOED9i56Z1Sv6_H2oBBc&export=download&confirm=t', 'spring', true, now() - interval '10 minutes'),
  ('Spring Ribbon', 'image', 'https://drive.usercontent.google.com/download?id=1aCLXX4WU-XJHWFZlo0QRUTJWpDAlAEJ9&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1EEqJSiRsJt0omM3e9B05v0FKbj4V64T_&export=download&confirm=t', 'spring', true, now() - interval '11 minutes'),
  ('Summer Beach', 'image', 'https://drive.usercontent.google.com/download?id=1az9YX9EggMmV1I_iW63TTHlKaEOPPmhT&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=196hVBbdiR7Eu-lF1Xt7rtIQ4jYl66P7U&export=download&confirm=t', 'summer', true, now() - interval '12 minutes'),
  ('Summer Ribbon', 'image', 'https://drive.usercontent.google.com/download?id=1bMMPAFLus1vdg1Y1PCCZYtXxFb0wdMi1&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1pTn1T2-aC7zRUp0H1y3xwn3OdX9Kt_PW&export=download&confirm=t', 'summer', true, now() - interval '13 minutes'),
  ('Fall Colors', 'image', 'https://drive.usercontent.google.com/download?id=15olaVutC7wcKJZv0IDEmTFQUzCsSxluK&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=14hLg8ZNiLtjt0eSiA0BNBUOAKQX1971s&export=download&confirm=t', 'fall', true, now() - interval '14 minutes'),
  ('Fall Ribbon', 'image', 'https://drive.usercontent.google.com/download?id=1jMX-xfW9U297Fu3-c63ayDrmElCbay8i&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1Dj4vxF_2kdSOA8NxCKGqGOpDK6onU9Hc&export=download&confirm=t', 'fall', true, now() - interval '15 minutes'),
  ('Halloween Night', 'image', 'https://drive.usercontent.google.com/download?id=1e-Wyn0REGHdMfKLo6u6rMRuTCL6hbsA1&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=18ceczMAtiFw-WWYE6AYcuzc8Lh6BRho5&export=download&confirm=t', 'halloween', true, now() - interval '16 minutes'),
  ('Spooky Ribbon', 'image', 'https://drive.usercontent.google.com/download?id=1Gw5WBCGW5LpMc1v7tdex7U1xB-L16Lej&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1fleshbj4Cu1NepD4gWR6HvnQcM7fWf1n&export=download&confirm=t', 'halloween', true, now() - interval '17 minutes'),
  ('Valentine Hearts', 'image', 'https://drive.usercontent.google.com/download?id=1QX4vt5v7m0AsZa3bSr-B1XDhj0UL2TuP&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1GXs2QSqaY6C2Yc5ANJUTsceICxsheMu7&export=download&confirm=t', 'valentine', true, now() - interval '18 minutes'),
  ('Love Ribbon', 'image', 'https://drive.usercontent.google.com/download?id=1NB8seMUvwNhrD1TnfSZfO9u7y9-jqRBh&export=download&confirm=t', 'https://drive.usercontent.google.com/download?id=1XYoYKwAL2MNYODxNIogtKe3rSd1NWPye&export=download&confirm=t', 'valentine', true, now() - interval '19 minutes')
ON CONFLICT (url) DO UPDATE SET season = EXCLUDED.season
  WHERE public.wallpapers.season IS NULL;
