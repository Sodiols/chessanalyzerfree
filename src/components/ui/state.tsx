import { CircleAlert, Info } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Notice({ tone = "info", children, action, className }: { tone?: "info" | "error"; children: ReactNode; action?: ReactNode; className?: string }) {
  const Icon = tone === "error" ? CircleAlert : Info;
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex flex-wrap items-start gap-x-3 gap-y-2 rounded-md border px-3 py-2.5 text-sm", tone === "error" ? "border-blunder/50 bg-blunder/8" : "border-line bg-raised", className)}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", tone === "error" ? "text-blunder" : "text-soft")} aria-hidden />
      <div className="min-w-0 flex-1 basis-48">{children}</div>
      {action}
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="max-w-xl py-14">
      <h1 className="text-2xl">{title}</h1>
      <p className="mt-2 text-soft">{children}</p>
      {action && <div className="mt-5 flex flex-wrap gap-3">{action}</div>}
    </div>
  );
}

export function Loading({ children = "Loading…" }: { children?: ReactNode }) {
  return (
    <p role="status" className="py-10 text-soft">
      {children}
    </p>
  );
}

export function Progress({ value, label }: { value: number; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} className="h-1.5 overflow-hidden rounded-full bg-line">
      <div className="h-full origin-left bg-emerald transition-transform duration-200" style={{ transform: `scaleX(${value})` }} />
    </div>
  );
}

export function PageHeader({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 pt-8 pb-6">
      <div className="max-w-2xl">
        <h1 className="text-2xl sm:text-[1.75rem]">{title}</h1>
        {children && <p className="mt-2 text-soft">{children}</p>}
      </div>
      {action}
    </header>
  );
}
