import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.");

const dateFormat = new Intl.DateTimeFormat("en", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
export const formatDate = (iso?: string) => (iso ? dateFormat.format(new Date(iso)) : "Date unknown");

export const percent = (value: number) => `${Math.round(value * 100)}%`;

export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
