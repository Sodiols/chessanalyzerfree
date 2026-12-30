"use client";
import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { cloudEnabled } from "@/config/env";
import { site } from "@/config/site";
import { useSession } from "@/features/accounts/session";
import { useOnline } from "@/lib/use-media";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";

const LINKS = [
  ["/analyzer", "Analyzer"],
  ["/training", "Training"],
  ["/dashboard", "Dashboard"],
  ["/openings", "Openings"],
  ["/reports", "Reports"],
  ["/settings", "Settings"],
] as const;

export function Header() {
  const path = usePathname();
  const session = useSession();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const links = (className: string) =>
    LINKS.map(([href, label]) => {
      const active = path === href || path.startsWith(`${href}/`);
      return (
        <Link key={href} href={href} aria-current={active ? "page" : undefined} onClick={() => setOpen(false)} className={cn("rounded-sm text-soft hover:text-ink", active && "font-semibold text-ink", className)}>
          {label}
        </Link>
      );
    });
  return (
    <header className="no-print border-b border-line">
      <div className="mx-auto flex h-14 max-w-[100rem] items-center gap-6 px-4 lg:px-6">
        <Link href="/" className="font-bold whitespace-nowrap" style={{ fontStretch: "118%" }}>
          {site.name}
        </Link>
        <nav aria-label="Main" className="hidden gap-5 text-sm md:flex">
          {links("py-1")}
        </nav>
        <div className="ml-auto flex items-center gap-3 text-sm">
          {!online && <span role="status" className="text-inaccuracy">Offline</span>}
          {cloudEnabled &&
            session.status !== "loading" &&
            (session.status === "signed-in" ? (
              <Link href="/settings" className="hidden max-w-48 truncate text-soft hover:text-ink sm:block">
                {session.email}
              </Link>
            ) : (
              <Link href="/login" className="text-soft hover:text-ink">
                Sign in
              </Link>
            ))}
          <Button variant="quiet" size="icon" aria-label="Menu" className="md:hidden" onClick={() => setOpen(true)}>
            <Menu />
          </Button>
        </div>
      </div>
      <Dialog open={open} onOpenChange={setOpen} title="Menu">
        <nav aria-label="Menu" className="flex flex-col">
          {links("border-b border-line/60 py-3 text-lg")}
        </nav>
      </Dialog>
    </header>
  );
}
