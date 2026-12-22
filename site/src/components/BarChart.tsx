import { useState } from "preact/hooks";
import { Icon } from "./Filters.tsx";

export type Bar = { key: string; label: string; values: (number | null)[]; texts: string[]; note?: string; muted?: boolean; color?: string };

export function BarChart({ bars, colors, limit, onPick, chosen, action }: { bars: Bar[]; colors: string[]; limit?: number; onPick?: (key: string) => void; chosen?: string[]; action?: string }) {
  const [all, setAll] = useState(false);
  const top = Math.max(...bars.flatMap((bar) => bar.values.map((value) => value ?? 0)), Number.MIN_VALUE);
  const shown = limit && !all ? bars.slice(0, limit) : bars;
  return (
    <div class="bars">
      <ul>
        {shown.map((bar) => {
          const picked = chosen?.includes(bar.key) ?? false;
          const body = (
            <>
              <span class="bar-name">
                {picked && <Icon name="check" />}
                {bar.label}
                {bar.note && <small>{bar.note}</small>}
              </span>
              {bar.values.map((value, i) => (
                <span class="bar-line" key={i}>
                  <span class="bar-track">
                    <i style={{ clipPath: `inset(0 calc(100% - max(3px, ${((value ?? 0) / top) * 100}%)) 0 0 round 0 5px 5px 0)`, background: bar.color ?? (bar.muted ? "var(--rest)" : colors[i]) }} />
                  </span>
                  <span class="bar-value">{bar.texts[i]}</span>
                </span>
              ))}
            </>
          );
          return (
            <li key={bar.key}>
              {onPick ? (
                <button type="button" class="bar" aria-pressed={picked} title={action} onClick={() => onPick(bar.key)}>
                  {body}
                </button>
              ) : (
                <div class="bar">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      {limit && bars.length > limit && (
        <button type="button" class="text-button" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${bars.length}`}
        </button>
      )}
    </div>
  );
}
