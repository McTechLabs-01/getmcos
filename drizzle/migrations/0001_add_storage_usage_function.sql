CREATE OR REPLACE FUNCTION public.get_storage_usage(_user_id uuid)
RETURNS bigint
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$
  SELECT coalesce(sum(size_bytes), 0)::bigint FROM public.cloud_files WHERE user_id = _user_id;
$$;
REVOKE EXECUTE ON FUNCTION public.get_storage_usage(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_storage_usage(uuid) TO authenticated, service_role;
