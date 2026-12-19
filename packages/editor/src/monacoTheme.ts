/** Monaco token rules accept #RRGGBB/#RRGGBBAA, not CSS shorthand colors. */
export function normalizeMonacoColor(value: string, fallback: string): string {
  const expand = (input: string) => {
    const match = input.trim().match(/^#([\da-f]{3}|[\da-f]{4})$/i);
    return match ? `#${[...match[1]].map((part) => part + part).join("")}` : input.trim();
  };
  const color = expand(value);
  if (/^#(?:[\da-f]{6}|[\da-f]{8})$/i.test(color)) return color;
  const safeFallback = expand(fallback);
  return /^#(?:[\da-f]{6}|[\da-f]{8})$/i.test(safeFallback) ? safeFallback : "#000000";
}
