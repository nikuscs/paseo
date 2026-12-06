import { createBadgeMemory } from "./editor-model";

// The plain composer (Android, GPUI) remembers no badges.
export const badgeMemory = createBadgeMemory(null);
