export type PointerActivationConstraint =
  | { distance: number }
  | { delay: number; tolerance: number };

export interface DragActivationConfig {
  movementDistance: number;
  touchHoldDelayMs: number;
  touchHoldTolerance: number;
  /** When set, mouse drags require holding still for this duration before activating. */
  holdDelayMs?: number;
}

export interface DragActivationConstraints {
  mouse: PointerActivationConstraint;
  touch: PointerActivationConstraint;
}

export function getDragActivationConstraints(
  useDragHandle: boolean,
  config: DragActivationConfig,
): DragActivationConstraints {
  const movement = { distance: config.movementDistance };
  const mouse =
    config.holdDelayMs !== undefined
      ? { delay: config.holdDelayMs, tolerance: config.touchHoldTolerance }
      : movement;
  const touch = useDragHandle
    ? { delay: config.touchHoldDelayMs, tolerance: config.touchHoldTolerance }
    : movement;

  return { mouse, touch };
}
