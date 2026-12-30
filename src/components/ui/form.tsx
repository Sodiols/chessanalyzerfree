import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const FIELD = "h-10 w-full min-w-0 rounded-md border border-line-strong bg-canvas px-3 text-ink placeholder:text-soft/80 disabled:opacity-50 aria-invalid:border-blunder";

export function Field({ label, hint, error, className, ...props }: ComponentProps<"input"> & { label: string; hint?: ReactNode; error?: string }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <input id={id} className={FIELD} aria-invalid={!!error || undefined} aria-describedby={hint || error ? `${id}-d` : undefined} {...props} />
      {(hint || error) && (
        <p id={`${id}-d`} className={cn("mt-1 text-sm", error ? "text-blunder" : "text-soft")}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function Select({ label, className, children, hideLabel, ...props }: ComponentProps<"select"> & { label: string; hideLabel?: boolean }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : "mb-1 block text-sm font-medium"}>
        {label}
      </label>
      <select id={id} className={cn(FIELD, "pr-8")} {...props}>
        {children}
      </select>
    </div>
  );
}

export function Checkbox({ label, hint, ...props }: ComponentProps<"input"> & { label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 py-1">
      <input type="checkbox" className="mt-1 size-4 shrink-0 accent-emerald" {...props} />
      <span>
        {label}
        {hint && <span className="block text-sm text-soft">{hint}</span>}
      </span>
    </label>
  );
}
