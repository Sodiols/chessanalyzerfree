"use client";
import { Logo } from "@/components/logo";

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ background: "#15181a", color: "#edeae2", fontFamily: "system-ui", padding: "2.5rem 1.5rem" }}>
        <div style={{ width: 150, marginBottom: "2.5rem" }}>
          <Logo />
        </div>
        <h1 style={{ fontSize: "1.5rem" }}>The app could not start</h1>
        <p>Your saved games are still in this browser.</p>
        <button onClick={reset} style={{ font: "inherit", padding: "0.6rem 1rem", border: 0, borderRadius: 5, background: "#4fb58c", color: "#0c1a14", fontWeight: 600 }}>
          Try again
        </button>
      </body>
    </html>
  );
}
