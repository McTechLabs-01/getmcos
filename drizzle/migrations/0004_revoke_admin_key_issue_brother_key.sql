-- The key issued in 0003 went to the wrong account; revoke it and issue a
-- replacement key to lilmctech@gmail.com instead.
-- Activation looks up key_hash only; key_ciphertext is a placeholder because
-- the encryption secret is server-side only, so website reveal is unavailable
-- for this key. The plaintext was delivered to the owner directly.
UPDATE public.product_keys
SET status = 'revoked', revoked_at = now()
WHERE key_hash = '135534edbc0de1554f39b7ee73c0ace2c4c1492780052de50f3d99f5b6ce4026'
  AND status = 'active';

INSERT INTO public.product_keys (user_id, release_id, key_hash, key_ciphertext, last_group, status, device_limit)
SELECT id, NULL, 'efb7adb446b5d01a18dc248d89f4a40202eb299cf2da4cdd3f0851d177932de3', 'v1.unavailable.unavailable', 'UALPD', 'active', 3
FROM public.profiles
WHERE lower(email) = 'lilmctech@gmail.com'
ON CONFLICT (key_hash) DO NOTHING;
