"use client";
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ background: "#15181a", color: "#edeae2", fontFamily: "system-ui", padding: "3rem 1.5rem" }}>
        <h1>The app could not start</h1>
        <p>Your saved games are still in this browser.</p>
        <button onClick={reset}>Try again</button>
      </body>
    </html>
  );
}
