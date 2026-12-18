import { useId } from "react";
import { cn } from "@/lib/utils";

export function McosBadge({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 64 64" className={cn("h-11 w-11 shrink-0", className)} role="img" aria-label="McOS gradient badge">
      <defs>
        <linearGradient id={`badge-${id}`} x1="8" y1="4" x2="58" y2="62" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--gradient-pink)" />
          <stop offset=".22" stopColor="var(--gradient-orange)" />
          <stop offset=".43" stopColor="var(--gradient-yellow)" />
          <stop offset=".65" stopColor="var(--gradient-green)" />
          <stop offset=".84" stopColor="var(--gradient-cyan)" />
          <stop offset="1" stopColor="var(--gradient-blue)" />
        </linearGradient>
      </defs>
      <path d="M19 5h39L46 59H7z" fill={`url(#badge-${id})`} />
      <path d="M26 17h19L37 47H18z" className="fill-badge-sheen" />
    </svg>
  );
}

export function McosWordmark({ className, badge = true }: { className?: string; badge?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      {badge ? <McosBadge /> : null}
      <span className="text-3xl font-black tracking-[-0.075em]" aria-label="McOS">
        <span>Mc</span><span className="gradient-text">OS</span>
      </span>
    </span>
  );
}
