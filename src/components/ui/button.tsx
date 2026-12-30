import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const VARIANTS = {
  primary: "bg-emerald text-emerald-ink font-semibold hover:bg-[#67c79f]",
  secondary: "border border-line-strong/70 bg-raised text-ink hover:border-line-strong hover:bg-[#30363b]",
  quiet: "text-soft hover:bg-raised hover:text-ink",
  danger: "border border-blunder/60 text-blunder hover:bg-blunder/10",
};
const SIZES = { md: "h-10 px-4", sm: "h-9 px-3 text-sm", icon: "size-10" };

type Props = ComponentProps<"button"> & { variant?: keyof typeof VARIANTS; size?: keyof typeof SIZES; asChild?: boolean };

export function Button({ variant = "secondary", size = "md", asChild, className, type = "button", ...props }: Props) {
  const Tag = asChild ? Slot.Root : "button";
  return (
    <Tag
      {...(!asChild && { type })}
      className={cn("inline-flex shrink-0 items-center justify-center gap-2 rounded-md whitespace-nowrap transition-[color,background-color,border-color,transform] duration-100 active:translate-y-px disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0", VARIANTS[variant], SIZES[size], className)}
      {...props}
    />
  );
}
