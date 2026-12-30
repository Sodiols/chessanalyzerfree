import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { cloudEnabled } from "@/config/env";
import { LoginForm } from "@/features/accounts/auth-forms";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };
export default function Page() {
  if (!cloudEnabled) notFound();
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
