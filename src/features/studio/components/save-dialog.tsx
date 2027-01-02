import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field } from "@/components/ui/form";
import type { SavedPosition } from "../library/record";

export type Details = Pick<SavedPosition, "name" | "description" | "notes" | "favorite">;
export const NO_DETAILS: Details = { name: "", description: "", notes: "", favorite: false };

const AREA = "w-full rounded-md border border-line-strong bg-canvas px-3 py-2";

/** Used for a new record and for changing the text of an old one. */
export function SaveDialog({ title, initial, onClose, onSave }: { title: string; initial: Details; onClose: () => void; onSave: (details: Details) => Promise<string | void> }) {
  const [details, setDetails] = useState(initial);
  const [error, setError] = useState("");
  const id = useId();
  const set = (part: Partial<Details>) => setDetails({ ...details, ...part });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={title} className="sheet max-w-md">
      <form
        noValidate
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const name = details.name.trim();
          if (!name) return setError("Give it a name, so you can find it again.");
          const problem = await onSave({ ...details, name });
          if (problem) setError(problem);
        }}
      >
        <Field label="Name" value={details.name} maxLength={120} autoFocus error={error} onChange={(e) => (set({ name: e.target.value }), setError(""))} />
        <Field label="Description" hint="Optional, shown in the list" value={details.description} maxLength={500} onChange={(e) => set({ description: e.target.value })} />
        <div>
          <label htmlFor={id} className="mb-1 block text-sm font-medium">
            Notes
          </label>
          <textarea id={id} rows={3} maxLength={5000} value={details.notes} onChange={(e) => set({ notes: e.target.value })} className={AREA} />
        </div>
        <Checkbox label="Favorite" checked={details.favorite} onChange={(e) => set({ favorite: e.target.checked })} />
        <div className="flex gap-2">
          <Button type="submit" variant="primary" className="h-11 flex-1">
            Save
          </Button>
          <Button className="h-11" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
