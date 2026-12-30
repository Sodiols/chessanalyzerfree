"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/form";
import { Notice } from "@/components/ui/state";
import { browserClient } from "./browser-client";
import { safePath } from "./safe-redirect";

const OFFLINE = "The account service could not be reached. Try again later. Everything except sync works without signing in.";

function useSubmit(task: (form: FormData) => Promise<string | void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      setError((await task(form)) ?? "");
    } catch {
      setError(OFFLINE);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, submit };
}

const value = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const confirmUrl = (next: string) => `${window.location.origin}/auth/confirm?next=${encodeURIComponent(next)}`;

function Shell({ title, intro, error, onSubmit, busy, action, children, links }: { title: string; intro: string; error: string; onSubmit: (e: FormEvent<HTMLFormElement>) => void; busy: boolean; action: string; children: ReactNode; links?: ReactNode }) {
  // Before the scripts load, the browser itself would submit the form. A GET would put the password in the address.
  // The fields wait as well: React may draw them again when it takes over, and anything typed by then would be lost.
  const ready = useSyncExternalStore(() => () => {}, () => true, () => false);
  return (
    <div className="mx-auto max-w-md py-12">
      <Logo variant="symbol" className="mb-6 h-12 w-auto" title="" />
      <h1 className="text-2xl">{title}</h1>
      <p className="mt-2 text-soft">{intro}</p>
      <form method="post" onSubmit={onSubmit} className="mt-6">
        <fieldset disabled={!ready} className="min-w-0 space-y-4">
          {children}
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" variant="primary" disabled={busy} className="w-full">
            {action}
          </Button>
        </fieldset>
      </form>
      {links && <div className="mt-5 flex flex-wrap justify-between gap-3 text-sm [&_a]:underline [&_a]:underline-offset-4">{links}</div>}
    </div>
  );
}

const Email = () => <Field label="Email" name="email" type="email" autoComplete="email" required />;

export function LoginForm() {
  const router = useRouter();
  const query = useSearchParams();
  const next = safePath(query.get("next"));
  const { busy, error, submit } = useSubmit(async (form) => {
    const { error: problem } = await browserClient()!.auth.signInWithPassword({ email: value(form, "email"), password: String(form.get("password")) });
    if (problem) return problem.status === 400 ? "That email and password do not match, or the email is not confirmed yet." : problem.status === 429 ? "Too many attempts. Wait a few minutes and try again." : OFFLINE;
    router.replace(next);
    router.refresh();
  });
  return (
    <Shell
      title="Sign in"
      intro="An account keeps the games you choose in the cloud and lets you share reports."
      busy={busy}
      error={error}
      onSubmit={submit}
      action="Sign in"
      links={
        <>
          <Link href={`/signup?next=${encodeURIComponent(next)}`}>Create an account</Link>
          <Link href="/forgot-password">Forgot your password?</Link>
        </>
      }
    >
      {query.get("problem") === "link" && !error && <Notice tone="error">That email link has expired or was already used. Sign in, or ask for a new one.</Notice>}
      <Email />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required />
    </Shell>
  );
}

function Sent({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-md py-12" role="status">
      <Logo variant="symbol" className="mb-6 h-12 w-auto" title="" />
      <h1 className="text-2xl">Check your email</h1>
      <p className="mt-2 text-soft">{children}</p>
    </div>
  );
}

export function SignupForm() {
  const next = safePath(useSearchParams().get("next"), "/settings");
  const [sent, setSent] = useState(false);
  const { busy, error, submit } = useSubmit(async (form) => {
    const { data, error: problem } = await browserClient()!.auth.signUp({ email: value(form, "email"), password: String(form.get("password")), options: { emailRedirectTo: confirmUrl(next) } });
    if (problem) return problem.code === "weak_password" ? "Choose a longer or less common password." : problem.status === 429 ? "Too many sign-ups right now. Try again in an hour." : problem.status && problem.status < 500 ? problem.message : OFFLINE;
    if (data.session) window.location.assign(next);
    else setSent(true);
  });
  if (sent) return <Sent>If this address can be used for a new account, a confirmation link is on its way. Open it on this device to finish.</Sent>;
  return (
    <Shell title="Create an account" intro="Games on this device stay here. You choose which ones to save to your account afterwards." busy={busy} error={error} onSubmit={submit} action="Create account" links={<Link href="/login">I already have an account</Link>}>
      <Email />
      <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters. This is not your Chess.com or Lichess password." />
    </Shell>
  );
}

export function ForgotForm() {
  const [sent, setSent] = useState(false);
  const { busy, error, submit } = useSubmit(async (form) => {
    const { error: problem } = await browserClient()!.auth.resetPasswordForEmail(value(form, "email"), { redirectTo: confirmUrl("/update-password") });
    if (problem && problem.status !== 400) return problem.status === 429 ? "A link was sent recently. Wait a minute before asking again." : OFFLINE;
    setSent(true);
  });
  if (sent) return <Sent>If there is an account for that address, a link to choose a new password is on its way.</Sent>;
  return (
    <Shell title="Reset your password" intro="We will email you a link to choose a new one." busy={busy} error={error} onSubmit={submit} action="Send link" links={<Link href="/login">Back to sign in</Link>}>
      <Email />
    </Shell>
  );
}

export function UpdatePasswordForm() {
  const router = useRouter();
  const { busy, error, submit } = useSubmit(async (form) => {
    const { error: problem } = await browserClient()!.auth.updateUser({ password: String(form.get("password")) });
    if (problem) return problem.code === "same_password" ? "That is already your password. Choose a different one." : problem.status === 401 || problem.name === "AuthSessionMissingError" ? "This link has expired. Ask for a new one from the sign-in page." : problem.message;
    router.replace("/settings");
    router.refresh();
  });
  return (
    <Shell title="Choose a new password" intro="You stay signed in on this device." busy={busy} error={error} onSubmit={submit} action="Save password">
      <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters." />
    </Shell>
  );
}
