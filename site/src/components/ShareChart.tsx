import { useState } from "preact/hooks";
import { percent } from "../format.ts";
import { Icon } from "./Filters.tsx";

export type Slice = { key: string; label: string; value: number; text: string; color: string };

const radius = 40;
const shareOf = (share: number) => percent(share).replace("less than ", "<");
const around = 2 * Math.PI * radius;

export function ShareChart({ slices, onPick, chosen, action }: { slices: Slice[]; onPick?: (key: string) => void; chosen?: string[]; action?: string }) {
  const [active, setActive] = useState<string>();
  const total = slices.reduce((sum, slice) => sum + slice.value, 0) || 1;
  const biggest = slices.reduce((top, slice) => (slice.value > top.value ? slice : top), slices[0]!);
  const shown = slices.find((slice) => slice.key === active) ?? slices.filter((slice) => chosen?.includes(slice.key)).sort((a, b) => b.value - a.value)[0] ?? biggest;
  const faded = (key: string) => (active ? active !== key : chosen ? !chosen.includes(key) : false);
  let before = 0;
  return (
    <div class="share">
      <div class="donut">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          {slices.map((slice) => {
            const size = (slice.value / total) * around;
            const gap = slices.length > 1 && size > 3 ? 1.2 : 0;
            const offset = -before;
            before += size;
            return <circle key={slice.key} cx="50" cy="50" r={radius} stroke={slice.color} stroke-dasharray={`${Math.max(0, size - gap)} ${around}`} stroke-dashoffset={offset} opacity={faded(slice.key) ? 0.25 : 1} onPointerEnter={() => setActive(slice.key)} onPointerLeave={() => setActive(undefined)} onClick={() => onPick?.(slice.key)} />;
          })}
        </svg>
        <p>
          <strong>{shareOf(shown.value / total)}</strong>
          <span>{shown.label}</span>
        </p>
      </div>
      <ul>
        {slices.map((slice) => {
          const picked = chosen?.includes(slice.key) ?? false;
          const body = (
            <>
              <i style={{ background: slice.color }}>{picked && <Icon name="check" />}</i>
              <span>{slice.label}</span>
              <strong>{shareOf(slice.value / total)}</strong>
              <small>{slice.text}</small>
            </>
          );
          return (
            <li key={slice.key} onPointerEnter={() => setActive(slice.key)} onPointerLeave={() => setActive(undefined)}>
              {onPick ? (
                <button type="button" aria-pressed={picked} title={action} onClick={() => onPick(slice.key)}>
                  {body}
                </button>
              ) : (
                <div>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
