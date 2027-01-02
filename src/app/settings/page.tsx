import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/page";
import { cloudEnabled } from "@/config/env";
import { serverEnv } from "@/config/server-env";
import { Settings } from "./settings";

export const metadata: Metadata = { title: "Settings", robots: { index: false } };
export default function SettingsPage() {
  return (
    <Page>
      <Suspense>
        <Settings canVerify={{ lichess: !!serverEnv.lichessClientId && !!serverEnv.supabaseSecretKey, chesscom: cloudEnabled && !!serverEnv.supabaseSecretKey }} />
      </Suspense>
    </Page>
  );
}
