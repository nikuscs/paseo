export function mergeWithRemainder(input: {
  currentOrder: string[];
  reorderedVisibleKeys: string[];
}): string[] {
  const reorderedSet = new Set(input.reorderedVisibleKeys);
  const remainder = input.currentOrder.filter((key) => !reorderedSet.has(key));
  return [...input.reorderedVisibleKeys, ...remainder];
}

/**
 * Writes a reordered visible slice back into the slots it occupied, so rows hidden between them
 * (behind Show more, or by a filter) keep their place. A visible row the stored order does not
 * know yet goes right after the last visible slot.
 */
export function mergeIntoVisibleSlots(input: {
  currentOrder: string[];
  reorderedVisibleKeys: string[];
}): string[] {
  const visible = new Set(input.reorderedVisibleKeys);
  const queue = [...input.reorderedVisibleKeys];
  const merged: string[] = [];
  let lastVisibleSlot = -1;
  for (const key of input.currentOrder) {
    if (visible.has(key)) {
      // A key stored twice has no second visible row to fill its slot; drop the duplicate.
      const next = queue.shift();
      if (next === undefined) continue;
      merged.push(next);
      lastVisibleSlot = merged.length - 1;
    } else {
      merged.push(key);
    }
  }
  merged.splice(lastVisibleSlot + 1, 0, ...queue);
  return merged;
}

export function hasVisibleOrderChanged(input: {
  currentOrder: string[];
  reorderedVisibleKeys: string[];
}): boolean {
  const visibleSet = new Set(input.reorderedVisibleKeys);
  const currentVisible = input.currentOrder.filter((key) => visibleSet.has(key));
  if (currentVisible.length !== input.reorderedVisibleKeys.length) {
    return true;
  }
  return input.reorderedVisibleKeys.some((key, index) => currentVisible[index] !== key);
}
