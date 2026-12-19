import type { Metric } from "@/lib/dossier";

export const date = (iso: string) => new Date(iso).toLocaleDateString("en", {month:"short", day:"numeric", year:"numeric"});
export function format(value: number | null, key: Metric | "rate" | "streak") {
  if (value === null) return "—";
  const percent = ["rate", "participation", "reduction"].includes(key);
  if (percent) return value.toFixed(1) + "%";
  return value.toLocaleString("en",{maximumFractionDigits:2,minimumFractionDigits:key === "kda" ? 2 : 0});
}
