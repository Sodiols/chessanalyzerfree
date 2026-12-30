import Link from "next/link";
import { site } from "@/config/site";

export function Footer() {
  return (
    <footer className="no-print mt-20 border-t border-line">
      <div className="mx-auto flex max-w-[100rem] flex-wrap justify-between gap-x-8 gap-y-3 px-4 py-6 text-sm text-soft lg:px-6">
        <p className="max-w-xl">{site.name} is independent and is not affiliated with Chess.com or Lichess.</p>
        <nav aria-label="About" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/method" className="hover:text-ink">How analysis works</Link>
          <Link href="/privacy" className="hover:text-ink">Privacy</Link>
          <Link href="/licenses" className="hover:text-ink">Licenses</Link>
        </nav>
      </div>
    </footer>
  );
}
