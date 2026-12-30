import type { Metadata } from "next";
import { Page } from "@/components/page";
import { Training } from "./training";

export const metadata: Metadata = { title: "Training", description: "Practise the decisions you got wrong in your own games, checked by a deeper search and repeated on a schedule.", alternates: { canonical: "/training" } };
export default function TrainingPage() {
  return (
    <Page>
      <Training />
    </Page>
  );
}
