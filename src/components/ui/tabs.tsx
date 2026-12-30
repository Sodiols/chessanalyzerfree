"use client";
import { Tabs as Primitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const Tabs = Primitive.Root;
export const TabsContent = Primitive.Content;

export function TabsList({ className, ...props }: ComponentProps<typeof Primitive.List>) {
  return <Primitive.List className={cn("flex gap-1 border-b border-line", className)} {...props} />;
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof Primitive.Trigger>) {
  return (
    <Primitive.Trigger
      className={cn("-mb-px h-10 border-b-2 border-transparent px-3 text-sm text-soft transition-colors hover:text-ink data-[state=active]:border-emerald data-[state=active]:font-semibold data-[state=active]:text-ink", className)}
      {...props}
    />
  );
}
