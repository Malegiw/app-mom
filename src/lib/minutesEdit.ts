/**
 * Times belong to sentences. After editing by hand, a line that was left alone keeps its time, a line
 * whose wording was corrected in place keeps it too, and a line that is new has none.
 */
export function keepTimes(before: string[], times: (number | null)[] | undefined, after: string[]): (number | null)[] {
  if (!times || times.length === 0) return after.map(() => null);
  const unused = new Set(before.map((_, index) => index));
  const result = after.map((line) => {
    const index = before.findIndex((old, position) => unused.has(position) && old.trim() === line.trim());
    if (index === -1) return undefined;
    unused.delete(index);
    return times[index] ?? null;
  });
  const sameShape = before.length === after.length;
  return result.map((time, index) => (time !== undefined ? time : sameShape && unused.has(index) ? (times[index] ?? null) : null));
}

export const toLines = (items: string[]): string => items.join("\n");

/** One item per line. Bullets and numbers that came along with pasted text are dropped. */
export const fromLines = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
