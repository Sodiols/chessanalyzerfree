import Link from "next/link";
import { site } from "@/config/site";
import { Logo } from "./logo";

export function Footer() {
  return (
    <footer className="no-print mt-20 border-t border-line">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-8 gap-y-4 py-7 text-sm text-soft">
        <Logo variant="symbol" className="h-7 w-auto text-ink" title="" />
        <p className="max-w-xl basis-64 grow">{site.name} is independent and is not affiliated with Chess.com or Lichess.</p>
        <nav aria-label="About" className="ml-auto flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/method" className="hover:text-ink">How analysis works</Link>
          <Link href="/privacy" className="hover:text-ink">Privacy</Link>
          <Link href="/licenses" className="hover:text-ink">Licenses</Link>
        </nav>
      </div>
    </footer>
  );
}
