import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/form";
import { NO_FILTERS, openingFamily, type Filters, type OwnGame } from "./stats";

const SPEEDS = ["bullet", "blitz", "rapid", "classical", "daily", "unknown"] as const;

export function FilterBar({ games, value, onChange }: { games: OwnGame[]; value: Filters; onChange: (f: Filters) => void }) {
  const set = (key: keyof Filters) => (e: { target: { value: string } }) => onChange({ ...value, [key]: e.target.value });
  const openings = [...new Set(games.map((g) => openingFamily(g.opening)))].sort();
  const speeds = SPEEDS.filter((s) => games.some((g) => g.speed === s));
  const active = Object.values(value).some(Boolean);
  return (
    <div role="group" aria-label="Filters" className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <Select label="Source" value={value.source} onChange={set("source")}>
        <option value="">All</option>
        <option value="lichess">Lichess</option>
        <option value="chesscom">Chess.com</option>
        <option value="pgn">PGN</option>
      </Select>
      <Select label="Color" value={value.side} onChange={set("side")}>
        <option value="">Both</option>
        <option value="w">White</option>
        <option value="b">Black</option>
      </Select>
      <Select label="Time control" value={value.speed} onChange={set("speed")}>
        <option value="">All</option>
        {speeds.map((s) => (
          <option key={s} value={s}>
            {s[0].toUpperCase() + s.slice(1)}
          </option>
        ))}
      </Select>
      <Select label="Opening" value={value.opening} onChange={set("opening")}>
        <option value="">All</option>
        {openings.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </Select>
      <Field label="From" type="date" value={value.from} onChange={set("from")} />
      <Field label="To" type="date" value={value.to} onChange={set("to")} />
      {active && (
        <Button size="sm" variant="quiet" className="justify-self-start" onClick={() => onChange(NO_FILTERS)}>
          Clear filters
        </Button>
      )}
    </div>
  );
}
