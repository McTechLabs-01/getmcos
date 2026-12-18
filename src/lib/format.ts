export function formatBytes(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "Not provided";
  if (value === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  const amount = value / 1024 ** index;
  return `${amount >= 10 || index === 0 ? amount.toFixed(0) : amount.toFixed(1)} ${units[index] ?? "B"}`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "Not yet";
  return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(value));
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "Not yet";
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function friendlyError(error: unknown): string {
  if (error instanceof Error) {
    if (error.message.includes("Invalid login")) return "That email and password do not match. Please try again.";
    if (error.message.includes("Email not confirmed")) return "Please confirm your email first, then sign in.";
    if (error.message.includes("User already registered")) return "An account already uses that email. Try signing in instead.";
    return error.message.replace(/^Unauthorized:\s*/i, "");
  }
  return "Something went wrong. Please try again.";
}
