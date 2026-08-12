import { useState } from "react";
import { X } from "lucide-react";

const MAX_CLASSES = 50;

/** Chip-based class taxonomy input (§9.2). Enter/comma adds; × removes.
 *  Trims whitespace; rejects case-insensitive duplicates silently. */
export function ClassInput({
  classes,
  onChange,
}: {
  classes: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const add = () => {
    const value = draft.trim();
    if (!value || classes.length >= MAX_CLASSES) {
      setDraft("");
      return;
    }
    const exists = classes.some((c) => c.toLowerCase() === value.toLowerCase());
    if (!exists) onChange([...classes, value]);
    setDraft("");
  };

  return (
    <div className="flex flex-wrap gap-sm rounded-md border border-outline-variant/40 bg-surface-container-low p-md">
      {classes.map((c) => (
        <span
          key={c}
          className="inline-flex items-center gap-1.5 rounded-sm border border-outline-variant/40 bg-on-surface/5 py-1 pl-md pr-sm font-mono text-label-md font-medium text-on-surface"
        >
          {c}
          <button
            type="button"
            onClick={() => onChange(classes.filter((x) => x !== c))}
            className="leading-none text-on-surface-variant hover:text-danger"
            aria-label={`Remove ${c}`}
          >
            <X size={11} />
          </button>
        </span>
      ))}
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          } else if (e.key === "Backspace" && !draft && classes.length) {
            onChange(classes.slice(0, -1));
          }
        }}
        onBlur={add}
        placeholder={classes.length ? "add class…" : "e.g. forest, urban, water…"}
        className="min-w-[120px] flex-1 bg-transparent px-1 py-1 font-mono text-label-md text-on-surface outline-none placeholder:text-on-surface-variant/60"
      />
    </div>
  );
}
