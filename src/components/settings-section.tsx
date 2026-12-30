import type { ReactNode } from "react";

/** What a group of settings is for on the left, its controls on the right. */
export function SettingsSection({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-x-12 gap-y-5 md:grid-cols-[17rem_minmax(0,1fr)]">
      <div>
        <h2 className="text-lg">{title}</h2>
        <p className="mt-1.5 text-sm text-soft">{intro}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
