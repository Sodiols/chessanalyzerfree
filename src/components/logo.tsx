import { site } from "@/config/site";
import brand from "@/config/brand.json";

const GAP = 11;

/**
 * The symbol is a P on a grid of two by three squares. From its foot, a knight goes two up and one across
 * and lands on the small square. The paths live in brand.json, which also feeds `npm run brand:build`.
 */
export function Logo({ variant = "full", className, title = site.name }: { variant?: "full" | "symbol"; className?: string; /** Empty when the name is already in the text next to it. */ title?: string }) {
  const { symbol, wordmark } = brand;
  const width = variant === "full" ? symbol.width + GAP + wordmark.width : symbol.width;
  return (
    <svg viewBox={`0 0 ${width} ${variant === "full" ? 38 : symbol.height}`} fill="currentColor" fillRule="evenodd" className={className} {...(title ? { role: "img", "aria-label": title } : { "aria-hidden": true })}>
      <path d={symbol.path} />
      {variant === "full" && <path d={wordmark.path} transform={`translate(${symbol.width + GAP} 6)`} />}
    </svg>
  );
}
