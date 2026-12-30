import type { Metadata } from "next";
import { Page } from "@/components/page";
import { Openings } from "./openings";

export const metadata: Metadata = { title: "Openings", description: "Your own opening repertoire: what you play, how it scores and where it goes wrong.", alternates: { canonical: "/openings" } };
export default function OpeningsPage() {
  return (
    <Page>
      <Openings />
    </Page>
  );
}
