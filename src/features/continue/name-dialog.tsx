import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/form";

/** The game is stored anyway. A name makes it easy to find again. */
export function NameDialog({ initial, onClose, onSave }: { initial: string; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(initial);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title="Save continuation" description="Every move is kept in this browser already. A name helps you find it again under “Continue practicing”." className="sheet max-w-md">
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(name.trim());
        }}
      >
        <Field label="Name" value={name} maxLength={120} autoFocus onChange={(e) => setName(e.target.value)} />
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
