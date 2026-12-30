import type { ReactNode } from "react";
import { PageHeader } from "./ui/state";
import { Page } from "./page";

export function Prose({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <Page>
      <PageHeader title={title}>{intro}</PageHeader>
      <div className="max-w-2xl space-y-4 pb-6 [&_a]:underline [&_a]:underline-offset-4 [&_h2]:pt-6 [&_h2]:text-xl [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5">{children}</div>
    </Page>
  );
}
