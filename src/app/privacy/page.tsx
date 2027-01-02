import type { Metadata } from "next";
import { Prose } from "@/components/prose";
import { cloudEnabled } from "@/config/env";

export const metadata: Metadata = { title: "Privacy", description: "What stays on your device, what is sent, and how to delete it.", alternates: { canonical: "/privacy" } };

export default function PrivacyPage() {
  return (
    <Prose title="Privacy" intro="What stays on your device, what is sent, and how to delete it.">
      <h2>On your device</h2>
      <p>Games, analysis, training history, positions from Position Studio, continued games and saved usernames are stored in this browser. Analysis runs on your own device. PGN you paste or upload is read there and is not sent anywhere. You can export or delete all of it in Settings.</p>
      <h2>When you import by link or username</h2>
      <p>The game ID, or the username and month, goes to our server, which asks Lichess or Chess.com for the public games. Private parts of a Lichess link are removed before anything is sent. Answers are held in server memory for a short time to avoid asking twice, and are not saved to a database. Your network address is used to limit how often imports can run and is not written to our logs by this app. The hosting provider keeps its own request logs.</p>
      {cloudEnabled && (
        <>
          <h2>With an account</h2>
          <p>Your email address and sign-in are handled by Supabase. Only the games you choose to save are uploaded, with their analysis and training. Other users cannot read them. Your account and everything in it can be deleted in Settings, immediately.</p>
          <h2>Shared reports</h2>
          <p>A shared link shows a copy of one report, without names, dates and comments unless you include them. Anyone with the link can read it until it expires or you turn it off. The secret part of the link is never sent to our web server, and only a fingerprint of it is stored.</p>
        </>
      )}
      <h2>Cookies and tracking</h2>
      <p>There is no advertising and no tracking. {cloudEnabled ? "Cookies are used only to keep you signed in." : "No cookies are set."}</p>
    </Prose>
  );
}
