import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { Icon } from "./Filters.tsx";

export type Line = { name: string; color: string; values: (number | null)[] };
export type Tick = { at: number; label: string };
export type Mark = { at: number; label: string; color: string; below?: boolean };
type Props = { marks?: Mark[]; lines: Line[]; names: string[]; ticks: Tick[]; exact: (value: number | null) => string; short: (value: number) => string; label: string; hint: string; extra?: string; onSelect?: (from: number, to: number) => void };

const glideTime = 400;
const headroom = 1.08;
const usualWidth = 700;
const letterWidth = 7.4;
const labelGap = 14;

function fitTicks(ticks: Tick[], width: number): Tick[] {
  let free = -Infinity;
  return ticks.filter((tick) => {
    const size = tick.label.length * letterWidth;
    const start = tick.at * width - (tick.at > 0.9 ? size * 0.6 : 0);
    if (start < free) return false;
    free = start + size + labelGap;
    return true;
  });
}
const settle = (time: number) => 1 - (1 - time) ** 4;

function resample(values: (number | null)[], size: number): (number | null)[] {
  if (values.length === size) return values;
  return Array.from({ length: size }, (_, i) => values[size === 1 ? 0 : Math.round((i / (size - 1)) * (values.length - 1))] ?? null);
}

function useGlide(target: (number | null)[][]): (number | null)[][] {
  const shown = useRef(target);
  const [, redraw] = useState(0);
  const key = JSON.stringify(target);
  useEffect(() => {
    const finish = () => {
      shown.current = target;
      redraw((n) => n + 1);
    };
    if (JSON.stringify(shown.current) === key) return;
    if (shown.current.length !== target.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return finish();
    const start = shown.current.map((values, i) => resample(values, target[i]!.length));
    const began = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const time = Math.min(1, Math.max(0, (now - began) / glideTime));
      if (time === 1) return finish();
      shown.current = target.map((values, line) => values.map((value, i) => (value === null ? null : (start[line]![i] ?? value) + (value - (start[line]![i] ?? value)) * settle(time))));
      redraw((n) => n + 1);
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [key]);
  const ready = shown.current.length === target.length && shown.current.every((values, i) => values.length === target[i]!.length);
  return ready ? shown.current : target;
}

function scale(highest: number): { top: number; steps: number[] } {
  const rough = Math.max(highest, 0.001) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((size) => size * power).find((size) => size >= rough)!;
  const top = Math.max(highest, 0.001) * headroom;
  return { top, steps: Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => step * i) };
}

export function LineChart({ lines, names, ticks, exact, short, label, hint, extra, onSelect, marks = [] }: Props) {
  const [active, setActive] = useState<number>();
  const [anchor, setAnchor] = useState<number>();
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(usualWidth);
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width));
    watch.observe(plot.current!);
    return () => watch.disconnect();
  }, []);
  const { top, steps } = scale(Math.max(0, ...lines.flatMap((line) => line.values.map((value) => value ?? 0))));
  const heights = useGlide(lines.map((line) => line.values.map((value) => (value === null ? null : value / top))));
  const last = names.length - 1;
  const at = active === undefined ? undefined : Math.min(active, last);
  const x = (i: number) => (last <= 0 ? 0.5 : i / last);
  const single = lines.length === 1;

  const draw = (values: (number | null)[]) => {
    let pen = false;
    return values
      .map((value, i) => {
        if (value === null) {
          pen = false;
          return "";
        }
        const move = pen ? "L" : "M";
        pen = true;
        return `${move}${(x(i) * 1000).toFixed(1)} ${(100 - value * 100).toFixed(2)}`;
      })
      .join("");
  };
  const locate = (event: PointerEvent) => {
    const edge = plot.current!.getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (event.clientX - edge.left) / edge.width)) * last);
  };
  const release = (event: PointerEvent) => {
    const end = locate(event);
    if (anchor !== undefined && onSelect && Math.abs(end - anchor) >= 1) onSelect(Math.min(anchor, end), Math.max(anchor, end));
    setAnchor(undefined);
  };
  const leave = () => {
    if (anchor === undefined) setActive(undefined);
  };
  const press = (event: KeyboardEvent) => {
    const from = at ?? last;
    const next = { ArrowLeft: from - 1, ArrowDown: from - 1, ArrowRight: from + 1, ArrowUp: from + 1, Home: 0, End: last }[event.key];
    if (event.key === "Escape") setActive(undefined);
    if (next === undefined) return;
    event.preventDefault();
    setActive(Math.max(0, Math.min(last, next)));
  };
  const spoken = at ?? last;

  return (
    <div class="line-chart">
      {!single && (
        <ul class="legend">
          {lines.map((line) => (
            <li key={line.name}>
              <i style={{ background: line.color }} />
              {line.name}
              {at !== undefined && <strong>{exact(line.values[at] ?? null)}</strong>}
            </li>
          ))}
        </ul>
      )}
      <p class="reading">
        {at === undefined ? (
          <span>
            {hint}
            {extra && <span class="with-mouse"> {extra}</span>}
          </span>
        ) : (
          <>
            {single && <strong>{exact(lines[0]!.values[at] ?? null)}</strong>}
            <span>{names[at]}</span>
          </>
        )}
      </p>
      <div class="frame">
        {steps.map((step) => (
          <div class="rule" style={{ bottom: `${(step / top) * 100}%` }} key={step}>
            <span>{step === 0 ? "0" : short(step)}</span>
          </div>
        ))}
        <div
          ref={plot}
          class="plot"
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={1}
          aria-valuemax={names.length}
          aria-valuenow={spoken + 1}
          aria-valuetext={`${names[spoken]}: ${lines.map((line) => `${single ? "" : `${line.name} `}${exact(line.values[spoken] ?? null)}`).join(", ")}`}
          onPointerDown={(event) => {
            setActive(locate(event));
            if (event.pointerType === "mouse" && onSelect) {
              event.currentTarget.setPointerCapture(event.pointerId);
              setAnchor(locate(event));
            }
          }}
          onPointerMove={(event) => setActive(locate(event))}
          onPointerUp={release}
          onPointerLeave={leave}
          onPointerCancel={() => {
            setAnchor(undefined);
            setActive(undefined);
          }}
          onKeyDown={press}
          onBlur={() => setActive(undefined)}
        >
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
            {single && last > 0 && <path class="area" d={`${draw(heights[0]!)}L1000 100L0 100Z`} />}
            {heights.map((values, i) => (
              <path class="line" style={{ stroke: lines[i]!.color }} d={draw(values)} key={lines[i]!.name} />
            ))}
          </svg>
          {at === undefined &&
            marks.map((mark) => {
              const height = heights[0]?.[mark.at];
              return (
                height !== null &&
                height !== undefined && (
                  <span class="mark-point" key={mark.at} data-below={mark.below} data-side={x(mark.at) < 0.2 ? "left" : x(mark.at) > 0.8 ? "right" : "middle"} style={{ left: `${x(mark.at) * 100}%`, bottom: `${height * 100}%` }}>
                    <i style={{ background: mark.color }} />
                    <b>{mark.label}</b>
                  </span>
                )
              );
            })}
          {anchor !== undefined && at !== undefined && <i class="band" style={{ left: `${x(Math.min(anchor, at)) * 100}%`, width: `${Math.abs(x(at) - x(anchor)) * 100}%` }} />}
          {at !== undefined && <i class="cursor" style={{ left: `${x(at) * 100}%` }} />}
          {heights.map((values, i) => {
            const point = at ?? (last === 0 ? 0 : undefined);
            const height = point === undefined ? null : values[point];
            return height !== null && height !== undefined && <i class="dot" key={lines[i]!.name} style={{ left: `${x(point!) * 100}%`, bottom: `${height * 100}%`, background: lines[i]!.color }} />;
          })}
        </div>
      </div>
      <div class="ticks" aria-hidden="true">
        {fitTicks(ticks, width).map((tick) => (
          <span key={tick.at} style={{ left: `${tick.at * 100}%` }} data-edge={tick.at > 0.9}>
            {tick.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export type Unit = "month" | "week" | "day" | "hour";
export type Point = { from: number; to: number; name: string; values: (number | null)[] };
export type Pin = { at: number; value: number; label: string; color: string };
type TimeProps = {
  id: string;
  length: number;
  base: Unit;
  colors: string[];
  lineNames: string[];
  bars?: boolean;
  colorAt?: (point: Point) => string | undefined;
  load: (unit: Unit, from: number, to: number) => Point[];
  ready: boolean;
  pins?: Pin[];
  startDate?: Date;
  exact: (value: number | null, unit: Unit) => string;
  short: (value: number) => string;
  label: string;
  note?: string;
  onUse?: (from: number, to: number) => void;
  tall?: boolean;
};

const units: Unit[] = ["month", "week", "day", "hour"];
const unitDays: Record<Unit, number> = { month: 30.4, week: 7, day: 1, hour: 1 / 13 };
const unitWords: Record<Unit, string> = { month: "one month", week: "one week", day: "one day", hour: "one hour" };
const mostPoints = 130;
const roomPerPoint = 5;
const shortest = 1;
const openHours = 13;
const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function chooseUnit(span: number, length: number, width: number, base: Unit): Unit {
  const fits = units.toReversed().find((unit) => span / unitDays[unit] <= Math.min(mostPoints, width / roomPerPoint)) ?? "month";
  const finest = span > length * 0.6 && length > 4 ? base : "hour";
  return units[Math.min(units.indexOf(fits), units.indexOf(finest))]!;
}

function timeTicks(from: number, to: number, startDate: Date | undefined): { at: number; label: string }[] {
  const span = to - from;
  const dateOf = (day: number) => new Date(startDate!.getTime() + day * 86_400_000);
  const ticks: { at: number; label: string }[] = [];
  const first = Math.max(0, Math.floor(from));
  if (span <= 3) {
    const every = span <= 1.5 ? 2 : 4;
    for (let day = first; day < to; day++)
      for (let hour = 0; hour < openHours; hour += every) {
        const clock = 11 + hour;
        const time = `${clock % 12 || 12} ${clock < 12 ? "AM" : "PM"}`;
        const name = startDate ? `${dateOf(day).getUTCDate()} ${monthNames[dateOf(day).getUTCMonth()]}` : `Day ${day + 1}`;
        ticks.push({ at: day + (hour + 0.5) / openHours, label: hour === 0 && span > 1 ? name : time });
      }
  } else if (startDate && span > 75) {
    for (let day = first; day < to; day++) {
      const date = dateOf(day);
      if (date.getUTCDate() === 1) ticks.push({ at: day, label: monthNames[date.getUTCMonth()]! + (date.getUTCMonth() === 0 ? ` ${date.getUTCFullYear()}` : "") });
    }
  } else {
    const every = Math.max(1, Math.ceil(span / 7));
    for (let day = Math.ceil(first / every) * every; day < to; day += every) ticks.push({ at: day + 0.5, label: startDate ? `${dateOf(day).getUTCDate()} ${monthNames[dateOf(day).getUTCMonth()]}` : `Day ${day + 1}` });
  }
  return ticks.map(({ at, label }) => ({ at: (at - from) / span, label })).filter(({ at }) => at >= 0 && at <= 0.99);
}

export function TimeChart(props: TimeProps) {
  const { id, length, base, colors, lineNames, bars, colorAt, load, ready, pins = [], startDate, exact, short, label, note, onUse, tall } = props;
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(usualWidth);
  const [view, setView] = useState({ from: 0, to: length });
  const [reading, setReading] = useState<number>();
  const [morph, setMorph] = useState(1);
  const goal = useRef(view);
  const frame = useRef(0);
  const armed = useRef(false);
  const fingers = useRef(new Map<number, number>());
  const pinch = useRef<{ span: number; middle: number; view: { from: number; to: number } } | undefined>(undefined);
  const drag = useRef<{ x: number; view: { from: number; to: number } } | undefined>(undefined);
  const before = useRef<{ id: string; draw: (x: number, line: number) => number | null } | undefined>(undefined);
  const morphed = useRef(id);
  const shown = view.to > length || view.to - view.from < Math.min(shortest, length) ? { from: 0, to: length } : view;
  const span = shown.to - shown.from;
  const zoomed = span < length - 0.01;
  const unit = chooseUnit(span, length, width, base);

  const points = useMemo(() => load(unit, Math.max(0, Math.floor(shown.from)), Math.min(length, Math.ceil(shown.to))), [load, unit, unit === "hour" ? Math.floor(shown.from) : 0, unit === "hour" ? Math.ceil(shown.to) : 0]);
  const middleOf = (point: Point) => (point.from + point.to) / 2;
  const x = (day: number) => (day - shown.from) / span;
  const inside = points.filter((point) => point.to > shown.from && point.from < shown.to);
  const visiblePins = pins.filter((pin) => pin.at >= shown.from && pin.at <= shown.to);
  const { top, steps } = scale(Math.max(0, ...inside.flatMap((point) => point.values.map((value) => value ?? 0)), ...visiblePins.map((pin) => pin.value)));
  const active = reading === undefined ? undefined : inside.reduce<Point | undefined>((best, point) => (!best || Math.abs(middleOf(point) - reading) < Math.abs(middleOf(best) - reading) ? point : best), undefined);

  const heightAt = (at: number, line: number): number | null => {
    const known = points.filter((point) => point.values[line] !== null && point.values[line] !== undefined);
    if (!known.length) return null;
    const day = shown.from + at * span;
    const next = known.findIndex((point) => middleOf(point) >= day);
    if (next === -1) return known.at(-1)!.values[line]! / top;
    if (next === 0) return known[0]!.values[line]! / top;
    const [a, b] = [known[next - 1]!, known[next]!];
    const part = (day - middleOf(a)) / (middleOf(b) - middleOf(a));
    return (a.values[line]! + (b.values[line]! - a.values[line]!) * part) / top;
  };

  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => entry && entry.contentRect.width > 0 && setWidth(entry.contentRect.width));
    watch.observe(plot.current!);
    return () => watch.disconnect();
  }, []);

  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const past = before.current;
  const morphing = past && past.id !== id;
  useEffect(() => {
    if (!past || past.id === id) return;
    if (still()) {
      before.current = { id, draw: heightAt };
      setMorph(1);
      return;
    }
    const began = performance.now();
    let request = requestAnimationFrame(function step(now) {
      const time = Math.min(1, Math.max(0, (now - began) / glideTime));
      if (time === 1) before.current = undefined;
      morphed.current = id;
      setMorph(time === 1 ? 1 : settle(time) * 0.999);
      if (time < 1) request = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(request);
  }, [id]);
  useEffect(() => {
    if (!before.current || before.current.id === id) before.current = { id, draw: heightAt };
  });
  useEffect(() => {
    cancelAnimationFrame(frame.current);
    goal.current = { from: 0, to: length };
    setView(goal.current);
    setReading(undefined);
  }, [length, startDate?.getTime()]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const aim = (from: number, to: number, instantly = false) => {
    if (!ready) return;
    const size = Math.min(length, Math.max(Math.min(shortest, length), to - from));
    const start = Math.max(0, Math.min(length - size, from + (to - from - size) / 2));
    goal.current = { from: start, to: start + size };
    if (instantly || still()) {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      setView(goal.current);
      return;
    }
    if (frame.current) return;
    frame.current = requestAnimationFrame(function step() {
      setView((now) => {
        const { from: a, to: b } = goal.current;
        const next = { from: now.from + (a - now.from) * 0.28, to: now.to + (b - now.to) * 0.28 };
        const close = Math.abs(next.from - a) + Math.abs(next.to - b) < (b - a) * 0.002;
        frame.current = close ? 0 : requestAnimationFrame(step);
        return close ? goal.current : next;
      });
    });
  };
  const zoom = (by: number, around = 0.5) => {
    const { from, to } = goal.current;
    const centre = from + (to - from) * around;
    aim(centre - (centre - from) * by, centre + (to - centre) * by);
  };
  const place = (clientX: number) => {
    const edge = plot.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - edge.left) / edge.width));
  };
  const actions = useRef({ zoom, aim, place });
  actions.current = { zoom, aim, place };

  useEffect(() => {
    const box = plot.current!;
    const turn = (event: WheelEvent) => {
      const { from, to } = goal.current;
      const sideways = Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey;
      const full = to - from >= length - 0.01;
      if (!armed.current && !event.ctrlKey) return;
      if (full && (sideways || event.deltaY > 0)) return;
      event.preventDefault();
      const scaleBy = event.deltaMode === 1 ? 30 : 1;
      if (sideways) {
        const move = (((event.deltaX || event.deltaY) * scaleBy) / box.clientWidth) * (to - from);
        actions.current.aim(from + move, to + move, true);
      } else actions.current.zoom(Math.exp(Math.max(-120, Math.min(120, event.deltaY * scaleBy)) * 0.0022), actions.current.place(event.clientX));
    };
    const disarm = () => {
      armed.current = false;
    };
    box.addEventListener("wheel", turn, { passive: false });
    addEventListener("scroll", disarm, { passive: true, capture: true });
    return () => {
      box.removeEventListener("wheel", turn);
      removeEventListener("scroll", disarm, { capture: true });
    };
  }, [length]);

  const press = (event: PointerEvent) => {
    fingers.current.set(event.pointerId, event.clientX);
    if (fingers.current.size === 2) {
      const [a, b] = [...fingers.current.values()] as [number, number];
      pinch.current = { span: Math.max(20, Math.abs(a - b)), middle: place((a + b) / 2), view: { ...shown } };
      setReading(undefined);
      return;
    }
    setReading(shown.from + place(event.clientX) * span);
    if (event.pointerType === "mouse" && zoomed) {
      plot.current!.setPointerCapture(event.pointerId);
      drag.current = { x: event.clientX, view: { ...shown } };
    }
  };
  const move = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && (event.movementX || event.movementY)) armed.current = true;
    if (fingers.current.has(event.pointerId)) fingers.current.set(event.pointerId, event.clientX);
    if (pinch.current && fingers.current.size === 2) {
      const [a, b] = [...fingers.current.values()] as [number, number];
      const start = pinch.current;
      const size = Math.min(length, Math.max(Math.min(shortest, length), ((start.view.to - start.view.from) * start.span) / Math.max(20, Math.abs(a - b))));
      const day = start.view.from + start.middle * (start.view.to - start.view.from);
      const left = day - place((a + b) / 2) * size;
      return aim(left, left + size, true);
    }
    if (drag.current) {
      const shift = ((drag.current.x - event.clientX) / plot.current!.clientWidth) * (drag.current.view.to - drag.current.view.from);
      return aim(drag.current.view.from + shift, drag.current.view.to + shift, true);
    }
    setReading(shown.from + place(event.clientX) * span);
  };
  const lift = (event: PointerEvent) => {
    fingers.current.delete(event.pointerId);
    if (fingers.current.size < 2) pinch.current = undefined;
    drag.current = undefined;
  };
  const leave = (event: PointerEvent) => {
    lift(event);
    armed.current = false;
    setReading(undefined);
  };
  const type = (event: KeyboardEvent) => {
    if (event.key === "+" || event.key === "=") zoom(0.6);
    else if (event.key === "-") zoom(1.7);
    else if (event.key === "0" || event.key === "Escape") aim(0, length);
    else {
      const at = active ? inside.indexOf(active) : inside.length;
      const next = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, Home: 0, End: inside.length - 1 }[event.key];
      if (next === undefined) return;
      const point = inside[Math.max(0, Math.min(inside.length - 1, next))];
      if (point) setReading(Math.max(shown.from, Math.min(shown.to, middleOf(point))));
    }
    event.preventDefault();
  };

  const progress = morphing ? (morphed.current === id ? morph : 0) : 1;
  const old = morphing && progress < 1 ? past.draw : undefined;
  const heightOf = (point: Point, line: number): number | null => {
    const value = point.values[line];
    if (value === null || value === undefined) return null;
    const now = value / top;
    if (!old) return now;
    const then = old(Math.max(0, Math.min(1, x(middleOf(point)))), line) ?? now;
    return then + (now - then) * progress;
  };
  const around = points.filter((point, i) => {
    const near = (other: Point | undefined) => other && other.to > shown.from && other.from < shown.to;
    return near(point) || near(points[i - 1]) || near(points[i + 1]);
  });
  const draw = (line: number) => {
    let pen = false;
    return around
      .map((point) => {
        const height = heightOf(point, line);
        if (height === null) return "";
        const step = `${pen ? "L" : "M"}${(x(middleOf(point)) * 1000).toFixed(1)} ${(100 - height * 100).toFixed(2)}`;
        pen = true;
        return step;
      })
      .join("");
  };
  const drawn = around.filter((point) => point.values[0] !== null);
  const spoken = active ?? inside.at(-1);
  const single = lineNames.length === 1;
  const target = visiblePins[0] ? x(visiblePins[0].at) : 0.5;

  return (
    <div class="line-chart" data-tall={tall}>
      {!single && (
        <ul class="legend">
          {lineNames.map((name, i) => (
            <li key={name}>
              <i style={{ background: colors[i] }} />
              {name}
              {active && <strong>{exact(active.values[i] ?? null, unit)}</strong>}
            </li>
          ))}
        </ul>
      )}
      <div class="chart-bar">
        <p class="reading">
          {active ? (
            <>
              {single && <strong>{exact(active.values[0] ?? null, unit)}</strong>}
              <span>{active.name}</span>
            </>
          ) : (
            <span>
              {note && !zoomed ? `${note} ` : ""}Each {bars ? "column" : "point"} is {unitWords[unit]}.<span class="with-mouse"> Scroll to zoom in{zoomed ? ", drag to move" : ""}.</span>
              <span class="with-touch"> Pinch to zoom, slide to read.</span>
            </span>
          )}
        </p>
        <div class="zoom" role="group" aria-label="Zoom">
          <button type="button" aria-label="Zoom out" disabled={!ready || !zoomed} onClick={() => zoom(1.8, target)}>
            <Icon name="minus" />
          </button>
          <button type="button" aria-label="Zoom in" disabled={!ready || span <= Math.min(shortest, length) + 0.01} onClick={() => zoom(0.55, target)}>
            <Icon name="plus" />
          </button>
        </div>
      </div>
      <div class="frame">
        {steps.map((step) => (
          <div class="rule" style={{ bottom: `${(step / top) * 100}%` }} key={step}>
            <span>{step === 0 ? "0" : short(step)}</span>
          </div>
        ))}
        <div
          ref={plot}
          class="plot time"
          role="slider"
          tabIndex={0}
          data-zoomed={zoomed}
          data-unit={unit}
          aria-label={`${label}. Use plus and minus to zoom.`}
          aria-valuemin={1}
          aria-valuemax={Math.max(1, inside.length)}
          aria-valuenow={spoken ? inside.indexOf(spoken) + 1 : 1}
          aria-valuetext={spoken ? `${spoken.name}: ${lineNames.map((name, i) => `${single ? "" : `${name} `}${exact(spoken.values[i] ?? null, unit)}`).join(", ")}` : "No data"}
          onPointerDown={press}
          onPointerMove={move}
          onPointerUp={lift}
          onPointerLeave={leave}
          onPointerCancel={leave}
          onDblClick={(event) => zoom(0.4, place(event.clientX))}
          onKeyDown={type}
          onBlur={() => setReading(undefined)}
        >
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
            {bars ? (
              around.map((point) => {
                const height = heightOf(point, 0) ?? 0;
                const left = x(point.from) * 1000;
                const wide = ((point.to - point.from) / span) * 1000;
                return <rect key={`${unit}${point.from}`} x={left + wide * 0.1} width={Math.max(0.5, wide * 0.8)} y={100 - height * 100} height={Math.max(0, height * 100)} style={{ fill: colorAt?.(point) ?? colors[0] }} opacity={active && active !== point ? 0.55 : 1} />;
              })
            ) : (
              <>
                {single && drawn.length > 1 && <path class="area" d={`${draw(0)}L${(x(middleOf(drawn.at(-1)!)) * 1000).toFixed(1)} 100L${(x(middleOf(drawn[0]!)) * 1000).toFixed(1)} 100Z`} />}
                {lineNames.map((name, i) => (
                  <path class="line" style={{ stroke: colors[i] }} d={draw(i)} key={name} />
                ))}
              </>
            )}
          </svg>
          {active && !bars && <i class="cursor" style={{ left: `${x(middleOf(active)) * 100}%` }} />}
          {!bars &&
            (active ?? (inside.length === 1 ? inside[0] : undefined)) &&
            lineNames.map((name, i) => {
              const point = active ?? inside[0]!;
              const height = heightOf(point, i);
              const at = x(middleOf(point));
              return height !== null && at >= 0 && at <= 1 && <i class="dot" key={name} style={{ left: `${at * 100}%`, bottom: `${height * 100}%`, background: colors[i] }} />;
            })}
          {!active &&
            visiblePins.map((pin) => (
              <span class="mark-point" key={pin.at} data-below={pin.value < Math.max(...visiblePins.map((other) => other.value)) || undefined} data-side={x(pin.at) < 0.2 ? "left" : x(pin.at) > 0.8 ? "right" : "middle"} style={{ left: `${x(pin.at) * 100}%`, bottom: `${(pin.value / top) * 100}%` }}>
                <i style={{ background: pin.color }} />
                <b>{pin.label}</b>
              </span>
            ))}
        </div>
      </div>
      <div class="ticks" aria-hidden="true">
        {fitTicks(timeTicks(shown.from, shown.to, startDate), width).map((tick) => (
          <span key={tick.label + tick.at.toFixed(2)} style={{ left: `${tick.at * 100}%` }} data-edge={tick.at > 0.9}>
            {tick.label}
          </span>
        ))}
      </div>
      {zoomed && (
        <div class="answer-actions">
          <button type="button" class="chip" onClick={() => aim(0, length)}>
            See all of it
          </button>
          {onUse && (
            <button type="button" class="chip" onClick={() => onUse(Math.floor(shown.from), Math.min(length, Math.ceil(shown.to)) - 1)}>
              Show these dates on the page
            </button>
          )}
        </div>
      )}
    </div>
  );
}
