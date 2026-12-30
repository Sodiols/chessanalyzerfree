import type { ReactNode } from "react";
import { Footer } from "./footer";

/** Standard page frame. The analyzer uses the full window instead. */
export function Page({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="mx-auto w-full max-w-5xl">{children}</div>
      <Footer />
    </>
  );
}
