import { useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { pageHead } from "@/lib/head";
import { LoadingState } from "@/components/States";

export const Route = createFileRoute("/auth/callback")({ head: () => pageHead("Confirming your McOS account", "Finishing secure McOS account confirmation."), component: AuthCallback });
function AuthCallback() { const navigate = useNavigate(); useEffect(() => { void supabase.auth.getSession().then(({ data }) => { void navigate({ to: data.session ? "/files" : "/sign-in" }); }); }, [navigate]); return <LoadingState label="Confirming your McOS account…" />; }
