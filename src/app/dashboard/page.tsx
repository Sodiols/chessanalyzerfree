import type { Metadata } from "next";
import { Page } from "@/components/page";
import { Dashboard } from "./dashboard";

export const metadata: Metadata = { title: "Dashboard", description: "Results, accuracy, recurring errors and time use across your own games.", alternates: { canonical: "/dashboard" } };
export default function DashboardPage() {
  return (
    <Page>
      <Dashboard />
    </Page>
  );
}
