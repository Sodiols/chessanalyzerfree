import type { Metadata } from "next";
import { Prose } from "@/components/prose";
import engine from "@/config/engine.json";
import { site } from "@/config/site";

export const metadata: Metadata = { title: "Licenses", description: "The open-source software and data this app is built on.", alternates: { canonical: "/licenses" } };

export default function LicensesPage() {
  return (
    <Prose title="Licenses" intro="This app is built on the work of others.">
      <h2>Chess engine</h2>
      <p>
        {engine.name}, from {engine.package}.js {engine.version}, by the Stockfish developers and Nathan Rugg, with a network by Chris Bao. It is distributed unmodified under the GNU General Public License, version 3. You can read the <a href={`${engine.directory}/LICENSE-GPL-3.0.txt`}>full license</a>, the{" "}
        <a href={`${engine.directory}/SOURCE.txt`}>build details</a> and the <a href={engine.source}>corresponding source code</a>.
      </p>
      <h2>Opening names</h2>
      <p>
        <a href="https://github.com/lichess-org/chess-openings">lichess-org/chess-openings</a>, released to the public domain under CC0 1.0.
      </p>
      <h2>Board, pieces and type</h2>
      <ul>
        <li>react-chessboard, MIT license.</li>
        <li>Chess pieces by Colin M.L. Burnett, CC BY-SA 3.0, as included in react-chessboard.</li>
        <li>Archivo typeface by Omnibus-Type, SIL Open Font License 1.1.</li>
        <li>Lucide icons, ISC license.</li>
      </ul>
      <h2>Sounds</h2>
      <p>
        The pieces are real recordings on a wooden board by <a href="https://freesound.org/people/el_boss/">el_boss</a>, released to the public domain under CC0 1.0. All other sounds were made for {site.name}.
      </p>
      <h2>Software</h2>
      <p>chess.js (BSD-2-Clause). Next.js, React, Radix UI, Recharts, Tailwind CSS, Zod and the Supabase client (MIT). idb (ISC).</p>
      <h2>Independence</h2>
      <p>{site.name} is not affiliated with, endorsed by or sponsored by Chess.com or Lichess. Their names are used only to say where games come from.</p>
      {site.sourceUrl && (
        <p>
          <a href={site.sourceUrl}>Source code of this app</a>
        </p>
      )}
    </Prose>
  );
}
