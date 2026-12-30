import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { cloudEnabled } from "@/config/env";
import { UpdatePasswordForm } from "@/features/accounts/auth-forms";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };
export default function Page() {
  if (!cloudEnabled) notFound();
  return (
    <Suspense>
      <UpdatePasswordForm />
    </Suspense>
  );
}
