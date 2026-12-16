export function shotFoundCount(params, shot) {
  const defaultValue = shot === "play" ? "3" : "0";
  const value = Number.parseInt(params.get("found") ?? defaultValue, 10);
  return Number.isFinite(value) ? Math.max(0, Math.min(7, value)) : 0;
}
