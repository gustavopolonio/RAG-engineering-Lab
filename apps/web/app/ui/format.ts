const number = new Intl.NumberFormat("en");
const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });
const dateTime = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const dateTimeWithYear = new Intl.DateTimeFormat("en", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatDate(value: string) {
  const date = new Date(value);
  const format = date.getFullYear() === new Date().getFullYear() ? dateTime : dateTimeWithYear;
  return format.format(date);
}

export function plural(count: number, noun: string) {
  return `${number.format(count)} ${count === 1 ? noun : noun + "s"}`;
}

export function formatCount(value: number | null | undefined) {
  return value == null ? "Unavailable" : number.format(value);
}

export function formatPercent(value: number | null | undefined) {
  return value == null ? "Unavailable" : percent.format(value);
}

export function formatDuration(milliseconds: number | null | undefined) {
  return milliseconds == null ? "Unavailable" : number.format(Math.round(milliseconds)) + " ms";
}

/** Uses seconds once a value reaches one second. */
export function formatLatency(milliseconds: number | null | undefined) {
  if (milliseconds == null) return "Unavailable";
  if (Math.abs(milliseconds) < 1_000) return number.format(Math.round(milliseconds)) + " ms";
  if (Math.abs(milliseconds) < 60_000) return (milliseconds / 1_000).toFixed(2) + " s";
  const seconds = Math.round(milliseconds / 1_000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

export function formatCost(cost: { amount: number; currency: string } | null | undefined) {
  if (!cost) return "Unavailable";
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency: cost.currency,
    minimumFractionDigits: cost.amount === 0 ? 0 : 4,
    maximumFractionDigits: Math.abs(cost.amount) < 0.01 ? 6 : 4,
  }).format(cost.amount);
}

export const textModels = ["gpt-6-luna", "gpt-6.1-terra"];

export function modelLabel(model: string | undefined) {
  if (model === "gpt-6-luna") return "GPT-6 Luna";
  if (model === "gpt-6.1-terra") return "GPT-6.1 Terra";
  return model ?? "Unavailable";
}

/** Turns a stored code such as GENERATION_TIMEOUT into readable text. */
export function codeLabel(code: string) {
  const text = code.replaceAll("_", " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
