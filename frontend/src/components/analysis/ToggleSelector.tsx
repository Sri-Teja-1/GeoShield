import { cn } from "../../lib/utils";

export interface ToggleOption<T extends string> {
  value: T;
  label: string;
}

/** Capsule toggle (§8): active option is a primary pill; inactive is muted. */
export function ToggleSelector<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: ToggleOption<T>[];
}) {
  return (
    <div className="inline-flex gap-0.5 rounded-md border border-outline-variant/40 bg-surface-container-high p-[3px]">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            className={cn(
              "rounded-sm px-md py-1.5 text-label-md font-medium transition-all duration-200",
              active ? "bg-primary text-on-primary" : "text-on-surface-variant hover:text-on-surface",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
