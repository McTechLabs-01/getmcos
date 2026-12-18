import {
  BookOpenCheck, Camera, CircleHelp, Cloud, Copy, Database, Download, EyeOff,
  FileCheck2, FilePenLine, Folder, FolderLock, Gauge, HardDrive, Heart, History,
  KeyRound, LifeBuoy, LockKeyhole, MessageSquareWarning, MessagesSquare, MonitorCheck,
  MonitorDown, Rainbow, Settings2, ShieldCheck, SlidersHorizontal, Smile, Sparkles,
  Terminal, Usb, UserRound, Waves, Wrench, type LucideIcon,
} from "lucide-react";
import type { ContentBlock } from "@/lib/types";

const icons: Record<string, LucideIcon> = {
  BookOpenCheck, Camera, CircleHelp, Cloud, Copy, Database, Download, EyeOff,
  FileCheck2, FilePenLine, Folder, FolderLock, Gauge, HardDrive, Heart, History,
  KeyRound, LifeBuoy, LockKeyhole, MessageSquareWarning, MessagesSquare, MonitorCheck,
  MonitorDown, Rainbow, Settings2, ShieldCheck, SlidersHorizontal, Smile, Sparkles,
  Terminal, Usb, UserRound, Waves, Wrench,
};

export function ContentIcon({ name, className }: { name: string; className?: string }) {
  const Icon = icons[name] ?? Sparkles;
  return <Icon className={className ?? "h-6 w-6"} aria-hidden="true" />;
}

export function ContentBlocks({ blocks, section, layout = "cards" }: { blocks: ContentBlock[]; section: string; layout?: "cards" | "list" }) {
  const filtered = blocks.filter((block) => block.section === section).sort((a, b) => a.sort_order - b.sort_order);
  if (layout === "list") {
    return <div className="space-y-5">{filtered.map((block) => (
      <article key={block.id} className="glass-panel flex gap-5 p-6 sm:p-8">
        <span className="icon-tile"><ContentIcon name={block.icon} /></span>
        <div><h2 className="text-2xl font-bold tracking-tight">{block.title}</h2><p className="mt-3 whitespace-pre-line text-lg leading-8 text-muted-foreground">{block.body}</p></div>
      </article>
    ))}</div>;
  }
  return <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">{filtered.map((block) => (
    <article key={block.id} className="glass-panel lift-card p-7">
      <span className="icon-tile"><ContentIcon name={block.icon} /></span>
      <h2 className="mt-6 text-2xl font-bold tracking-tight">{block.title}</h2>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">{block.body}</p>
    </article>
  ))}</div>;
}
