import Link from "next/link";
import { Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/state";

export default function NotFound() {
  return (
    <Page>
      <EmptyState title="There is no page here" action={<Button asChild variant="primary"><Link href="/analyzer">Open the analyzer</Link></Button>}>
        The address may be mistyped, or the page may have moved. Your saved games are not affected.
      </EmptyState>
    </Page>
  );
}
