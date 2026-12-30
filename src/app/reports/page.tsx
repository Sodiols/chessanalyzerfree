import type { Metadata } from "next";
import { Page } from "@/components/page";
import { Reports } from "./reports";

export const metadata: Metadata = { title: "Reports", description: "Printable reports and exports for the games you have analyzed.", alternates: { canonical: "/reports" } };
export default function ReportsPage() {
  return (
    <Page>
      <Reports />
    </Page>
  );
}
