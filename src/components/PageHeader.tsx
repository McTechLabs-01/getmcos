import type { ReactNode } from "react";

export function PageHeader({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: string; children?: ReactNode }) {
  return (
    <header className="page-header">
      <p className="eyebrow">{eyebrow}</p>
      <h1 className="mt-4 max-w-5xl text-5xl font-black leading-[1.02] tracking-[-0.055em] sm:text-6xl lg:text-7xl">{title}</h1>
      <p className="mt-6 max-w-3xl text-xl leading-8 text-muted-foreground sm:text-2xl sm:leading-9">{description}</p>
      {children ? <div className="mt-8 flex flex-wrap gap-3">{children}</div> : null}
    </header>
  );
}
