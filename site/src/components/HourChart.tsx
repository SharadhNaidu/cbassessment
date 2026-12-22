import { useState } from "preact/hooks";

export type Column = { key: string; label: string; short: string; values: (number | null)[]; texts: string[]; lit?: boolean; color?: string };

export function HourChart({ columns, colors, onPick, chosen, hint, names = [] }: { columns: Column[]; colors: string[]; onPick?: (key: string) => void; chosen?: string[]; hint: string; names?: string[] }) {
  const [active, setActive] = useState<string>();
  const top = Math.max(...columns.flatMap((column) => column.values.map((value) => value ?? 0)), Number.MIN_VALUE);
  const reading = columns.find((column) => column.key === active);
  const every = Math.ceil(columns.length / 14);
  const emphasis = columns.some((column) => column.lit);
  return (
    <div class="columns">
      <p class="reading" aria-live="polite">
        {reading ? (
          <>
            <strong>{reading.label}</strong>
            <span>{reading.texts.map((text, i) => (names[i] ? `${names[i]}: ${text}` : text)).join("   ")}</span>
          </>
        ) : (
          <span>{hint}</span>
        )}
      </p>
      <div class="column-row" onPointerLeave={() => setActive(undefined)}>
        {columns.map((column, at) => (
          <button
            type="button"
            class="column"
            key={column.key}
            aria-label={`${column.label}: ${column.texts.map((text, i) => (names[i] ? `${names[i]} ${text}` : text)).join(", ")}`}
            aria-pressed={onPick ? (chosen?.includes(column.key) ?? false) : undefined}
            data-active={active === column.key}
            onPointerEnter={() => setActive(column.key)}
            onFocus={() => setActive(column.key)}
            onBlur={() => setActive(undefined)}
            onClick={() => (onPick ? onPick(column.key) : setActive(column.key))}
          >
            <span class="column-plot">
              {column.values.map((value, i) => (
                <i key={i} style={{ clipPath: `inset(${100 - ((value ?? 0) / top) * 100}% 0 0 0 round 5px 5px 0 0)`, background: column.color ?? (emphasis && !column.lit ? "var(--rest)" : colors[i]) }} />
              ))}
            </span>
            <span class="column-label" data-second={columns.length <= 14 && column.short.length > 2 && columns.length > 8 && at % 2 !== 0}>{at % every === 0 ? column.short : ""}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
