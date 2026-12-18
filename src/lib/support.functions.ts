import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const supportSchema = z.object({
  name: z.string().trim().min(2, "Please enter your name.").max(100, "Keep your name under 100 characters."),
  email: z.string().trim().email("Enter a valid email address.").max(255),
  message: z.string().trim().min(10, "Tell us a little more so we can help.").max(4000, "Keep your message under 4,000 characters."),
  website: z.string().max(0).optional(),
});

export const submitSupportMessage = createServerFn({ method: "POST" })
  .inputValidator((input) => supportSchema.parse(input))
  .handler(async ({ data }) => {
    if (data.website) return { success: true };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("support_messages").insert({ name: data.name, email: data.email, message: data.message });
    if (error) throw new Error("Your message could not be saved. Please try again.");
    return { success: true };
  });
