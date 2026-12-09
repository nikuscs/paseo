/**
 * Jaro-Winkler similarity: 1 for identical strings, 0 for nothing in common.
 *
 * Edit distance counts every slip the same, so a word typed with three slips
 * ("igerkile" for "igerslike") is as far away as an unrelated word. Jaro-Winkler
 * counts the characters both strings share near the same position and rewards a
 * shared start, which is how people mistype names: the first letters right, the
 * rest scrambled.
 */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length === 0 || b.length === 0) return 0;

  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatched: boolean[] = [];
  const bMatched: boolean[] = [];
  let matches = 0;
  for (let i = 0; i < a.length; i += 1) {
    const end = Math.min(b.length, i + window + 1);
    for (let j = Math.max(0, i - window); j < end; j += 1) {
      if (bMatched[j] || a[i] !== b[j]) continue;
      aMatched[i] = true;
      bMatched[j] = true;
      matches += 1;
      break;
    }
  }
  if (matches === 0) return 0;

  // Matched characters that appear in a different order, counted in pairs.
  let outOfOrder = 0;
  let j = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (!aMatched[i]) continue;
    while (!bMatched[j]) j += 1;
    if (a[i] !== b[j]) outOfOrder += 1;
    j += 1;
  }
  const transpositions = outOfOrder / 2;

  const jaro = (matches / a.length + matches / b.length + (matches - transpositions) / matches) / 3;

  // Winkler's boost for a shared start, capped at four characters.
  let prefix = 0;
  while (prefix < 4 && prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix += 1;
  }
  return jaro + prefix * 0.1 * (1 - jaro);
}
