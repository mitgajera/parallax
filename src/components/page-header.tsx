import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface PageHeaderProps {
  icon: LucideIcon;
  eyebrow: string;
  title: string;
  description: ReactNode;
  note?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
}

export function PageHeader({ icon: Icon, eyebrow, title, description, note, aside, children }: PageHeaderProps) {
  return (
    <section className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 sm:pt-10">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex max-w-2xl flex-col gap-3">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground shadow-[0_0_0_1px_var(--border)]">
            <Icon aria-hidden className="size-3.5" />
            {eyebrow}
          </span>
          <h1 className="text-[2.5rem] leading-[1] font-semibold tracking-[-0.045em] text-balance sm:text-5xl">{title}</h1>
          <p className="text-sm text-pretty text-muted-foreground sm:text-base">{description}</p>
          {note && <p className="text-xs text-pretty text-muted-foreground">{note}</p>}
        </div>
        {aside && <div className="shrink-0">{aside}</div>}
      </div>
      {children && <div className="mt-6">{children}</div>}
    </section>
  );
}
