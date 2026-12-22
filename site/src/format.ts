const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayLength = 86_400_000;

export const count = (value: number) => Math.round(value).toLocaleString("en-IN");
export const rupees = (value: number) => `₹${count(value)}`;

export function shortRupees(value: number): string {
  const trim = (scaled: number, digits: number) => String(Number(scaled.toFixed(digits)));
  if (value >= 9_995_000) return `₹${trim(value / 10_000_000, 2)} crore`;
  if (value >= 99_950) return `₹${trim(value / 100_000, 1)} lakh`;
  return rupees(value);
}

export function aboutRupees(value: number): string {
  if (value >= 99_950) return shortRupees(value);
  const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(value, 1))) - 2);
  return rupees(Math.round(value / step) * step);
}

export function percent(share: number): string {
  const value = share * 100;
  if (value > 0 && value < 1) return "less than 1%";
  return `${Math.round(value)}%`;
}

export const toDate = (firstDay: string, day: number) => new Date(Date.parse(`${firstDay}T00:00:00Z`) + day * dayLength);
export const toIso = (firstDay: string, day: number) => toDate(firstDay, day).toISOString().slice(0, 10);
export const toDay = (firstDay: string, iso: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${firstDay}T00:00:00Z`)) / dayLength);
export const monthName = (date: Date) => months[date.getUTCMonth()]!;
export const longDate = (date: Date) => `${date.getUTCDate()} ${monthName(date)} ${date.getUTCFullYear()}`;

export function dateRange(from: Date, to: Date): string {
  if (from.getTime() === to.getTime()) return longDate(from);
  const sameYear = from.getUTCFullYear() === to.getUTCFullYear();
  const sameMonth = sameYear && from.getUTCMonth() === to.getUTCMonth();
  const start = sameMonth ? String(from.getUTCDate()) : sameYear ? `${from.getUTCDate()} ${monthName(from)}` : longDate(from);
  return `${start} to ${longDate(to)}`;
}

export function listNames(names: string[]): string {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export function hourName(hour: number): string {
  const clock = hour % 24;
  return `${clock % 12 || 12} ${clock < 12 ? "AM" : "PM"}`;
}

export function hourRange(from: number, to: number): string {
  const sameHalf = Math.floor((from % 24) / 12) === Math.floor((to % 24) / 12);
  return sameHalf ? `${from % 12 || 12} to ${hourName(to)}` : `${hourName(from)} to ${hourName(to)}`;
}

export const hourSpan = (from: number, to: number) => hourRange(from, to).replace(" to ", " and ");

export const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function rate(value: number): string {
  return value < 10 ? String(Number(value.toFixed(1))) : count(value);
}

export function saveCsv(name: string, rows: (string | number)[][]): void {
  const cell = (value: string | number) => (/[",\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value));
  const url = URL.createObjectURL(new Blob(["\ufeff", rows.map((row) => row.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
