-- Issue a product key to the site admin account.
-- Activation looks up key_hash only; key_ciphertext is a placeholder because
-- the encryption secret is server-side only, so website reveal is unavailable
-- for this key. The plaintext was delivered to the owner directly.
INSERT INTO public.product_keys (user_id, release_id, key_hash, key_ciphertext, last_group, status, device_limit)
SELECT id, NULL, '135534edbc0de1554f39b7ee73c0ace2c4c1492780052de50f3d99f5b6ce4026', 'v1.unavailable.unavailable', 'CUPG5', 'active', 3
FROM public.profiles
WHERE lower(email) = 'jayemm327@gmail.com'
ON CONFLICT (key_hash) DO NOTHING;
