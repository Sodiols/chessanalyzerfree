import { useId } from "react";
import { cn } from "@/lib/utils";

/** One choice out of a few. The chosen one carries the same emerald line as the navigation and the tabs. */
export function Segments<T extends string>({ label, hideLabel, value, options, onChange, className }: { label: string; hideLabel?: boolean; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void; className?: string }) {
  const name = useId();
  return (
    <fieldset className={className}>
      <legend className={hideLabel ? "sr-only" : "text-sm font-medium"}>{label}</legend>
      <div className="flex border-b border-line">
        {options.map(([key, text]) => (
          <label key={key} className={cn("-mb-px flex h-11 flex-1 cursor-pointer items-center justify-center border-b-2 border-transparent px-2 text-center text-sm text-soft hover:text-ink has-focus-visible:outline-2 has-focus-visible:outline-emerald lg:h-9", key === value && "border-emerald font-semibold text-ink")}>
            <input type="radio" name={name} checked={key === value} onChange={() => onChange(key)} className="sr-only" />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
