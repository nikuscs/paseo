import { AppearanceText as Text } from "@/appearance/text";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
} from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useVirtualizer } from "@tanstack/react-virtual";
import Check from "lucide-react-native/icons/check";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import type { SheetHeader, SheetKeyboard } from "@/components/adaptive-modal-sheet";
import {
  Combobox,
  type ComboboxDesktopPlacement,
  type ComboboxOption,
} from "@/components/ui/combobox";
import { controlIconSize, createControlGeometry } from "@/components/ui/control-geometry";
import { useContainedControlSize } from "@/components/ui/control-size";
import { PressHighlight } from "@/components/ui/press-highlight";
import { useToast } from "@/contexts/toast-context";
import type { KeyboardInputEvent } from "@/keyboard";
import type { Theme } from "@/styles/theme";
import { displayFontFamily, isMonospaceFamily } from "@/appearance/fonts";
import type { FontFamilyPickerProps } from "./font-family-picker";

export type { FontFamilyPickerProps } from "./font-family-picker";

const DEFAULT_FONT_VALUE = "__default__";
const ROW_HEIGHT = 32;
const LIST_VERTICAL_PADDING = 4;
const MAX_LIST_HEIGHT = 288;
const HEADER_ESTIMATED_HEIGHT = 86;
const POPOVER_MIN_WIDTH = 280;
const NO_OPTIONS: ComboboxOption[] = [];
const PICKER_KEYS = ["ArrowDown", "ArrowUp", "Enter"] as const;

const SCROLLER_STYLE: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  overflowX: "hidden",
  overscrollBehavior: "contain",
  paddingTop: LIST_VERTICAL_PADDING,
  paddingBottom: LIST_VERTICAL_PADDING,
};

const VIRTUAL_ROW_BASE_STYLE: CSSProperties = {
  position: "absolute",
  top: 0,
  left: 0,
  width: "100%",
  height: ROW_HEIGHT,
  paddingLeft: 4,
  paddingRight: 4,
  boxSizing: "border-box",
};

const EXPANDED_STATE = { expanded: true } as const;
const COLLAPSED_STATE = { expanded: false } as const;
const PREVIEW_SPAN_BASE_STYLE: CSSProperties = {
  display: "block",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

function resolvePopoverPlacement(
  anchor: View | null,
  desiredHeight: number,
): ComboboxDesktopPlacement {
  if (typeof window === "undefined" || !(anchor instanceof HTMLElement)) {
    return "bottom-end";
  }
  const rect = anchor.getBoundingClientRect();
  const margin = 16;
  const spaceBelow = window.innerHeight - rect.bottom - margin;
  const spaceAbove = rect.top - margin;
  return spaceBelow < desiredHeight && spaceAbove > spaceBelow ? "top-end" : "bottom-end";
}

const ThemedChevronDown = withUnistyles(ChevronDown);
const ThemedCheck = withUnistyles(Check);

const mutedIconColorMapping = (theme: Theme) => ({
  color: theme.colors.foregroundMuted,
});

function noop(): void {}

interface FontRowProps {
  id: string;
  item: string;
  family: string;
  isDefault: boolean;
  defaultBadgeLabel: string;
  selected: boolean;
  active: boolean;
  onSelect: (value: string) => void;
}

const FontOptionRow = memo(function FontOptionRow({
  id,
  item,
  family,
  isDefault,
  defaultBadgeLabel,
  selected,
  active,
  onSelect,
}: FontRowProps): ReactElement {
  const handlePress = useCallback(() => {
    onSelect(item);
  }, [item, onSelect]);

  const rowStyle = useMemo(() => [styles.optionRow, active ? styles.optionActive : null], [active]);

  const previewSpanStyle = useMemo<CSSProperties>(
    () => ({
      ...PREVIEW_SPAN_BASE_STYLE,
      fontFamily: displayFontFamily(family),
    }),
    [family],
  );

  return (
    <PressHighlight
      nativeID={id}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onPress={handlePress}
      style={rowStyle}
      highlightStyle={styles.optionHighlight}
    >
      <Text numberOfLines={1} style={styles.optionLabel}>
        <span data-pfont-preview="" style={previewSpanStyle}>
          {family}
        </span>
      </Text>
      <View style={styles.optionTrailing}>
        {isDefault ? <Text style={styles.defaultBadge}>{defaultBadgeLabel}</Text> : null}
        {selected ? <ThemedCheck size={14} uniProps={mutedIconColorMapping} /> : null}
      </View>
    </PressHighlight>
  );
});

function buildFilteredFontItems(input: {
  families: readonly string[];
  defaultFamily: string;
  selectedFamily: string;
  query: string;
}): string[] {
  const { families, defaultFamily, selectedFamily, query } = input;
  const trimmed = query.trim().toLowerCase();
  const hasCustomSelected = selectedFamily.length > 0 && !families.includes(selectedFamily);

  if (trimmed.length === 0) {
    const result: string[] = [DEFAULT_FONT_VALUE];
    if (hasCustomSelected) result.push(selectedFamily);
    result.push(...families);
    return result;
  }

  const prefixMatches: string[] = [];
  const substringMatches: string[] = [];

  if (defaultFamily.toLowerCase().startsWith(trimmed)) {
    prefixMatches.push(DEFAULT_FONT_VALUE);
  } else if (defaultFamily.toLowerCase().includes(trimmed)) {
    substringMatches.push(DEFAULT_FONT_VALUE);
  }

  if (hasCustomSelected) {
    const lowerSelected = selectedFamily.toLowerCase();
    if (lowerSelected.startsWith(trimmed)) {
      prefixMatches.push(selectedFamily);
    } else if (lowerSelected.includes(trimmed)) {
      substringMatches.push(selectedFamily);
    }
  }

  for (const family of families) {
    const lower = family.toLowerCase();
    if (lower.startsWith(trimmed)) {
      prefixMatches.push(family);
    } else if (lower.includes(trimmed)) {
      substringMatches.push(family);
    }
  }

  return [...prefixMatches, ...substringMatches];
}

function normalizeSelectedFamily(raw: string, families: readonly string[]): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return "";
  if (families.includes(trimmed)) return trimmed;
  const unquoted = trimmed.replace(/^(['"])(.*)\1$/, "$2").trim();
  if (unquoted.length > 0 && families.includes(unquoted)) return unquoted;
  return trimmed;
}

export function FontFamilyPicker({
  title,
  accessibilityLabel,
  defaultFamily,
  selectedFamily,
  families,
  requireMonospace = false,
  initialOpen = false,
  onSelect,
}: FontFamilyPickerProps): ReactElement {
  const { t } = useTranslation();
  const toast = useToast();
  const anchorRef = useRef<View | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const containedSize = useContainedControlSize();
  const size = containedSize ?? "md";
  const listboxId = useId();
  const optionIdPrefix = useId();

  // Always mount closed so anchorRef is attached before resolving placement and opening.
  const [open, setOpen] = useState(false);
  const [desktopPlacement, setDesktopPlacement] = useState<ComboboxDesktopPlacement>("bottom-end");
  const [query, setQuery] = useState("");
  const [searchResetKey, bumpSearchResetKey] = useReducer((key: number) => key + 1, 0);

  const normalizedSelected = normalizeSelectedFamily(selectedFamily, families);
  const selectedValue = normalizedSelected.length === 0 ? DEFAULT_FONT_VALUE : normalizedSelected;
  const displayLabel = normalizedSelected.length === 0 ? defaultFamily : normalizedSelected;

  const items = useMemo(
    () =>
      buildFilteredFontItems({
        families,
        defaultFamily,
        selectedFamily: normalizedSelected,
        query,
      }),
    [defaultFamily, families, normalizedSelected, query],
  );

  // Keep height stable while open (sized to the unfiltered list) so top-end popovers never
  // detach from their trigger when filtering and reopen placement is never stale.
  const unfilteredCount =
    1 +
    families.length +
    (normalizedSelected.length > 0 && !families.includes(normalizedSelected) ? 1 : 0);
  const popoverHeight =
    HEADER_ESTIMATED_HEIGHT +
    Math.min(unfilteredCount * ROW_HEIGHT + LIST_VERTICAL_PADDING * 2, MAX_LIST_HEIGHT);

  const [activeIndex, setActiveIndex] = useState(() => {
    const idx = items.indexOf(selectedValue);
    return idx >= 0 ? idx : 0;
  });

  // Reset highlighted index whenever the filtered list changes.
  useEffect(() => {
    if (!open) return;
    if (items.length === 0) {
      setActiveIndex(-1);
      return;
    }
    if (query.trim().length === 0) {
      const selectedIdx = items.indexOf(selectedValue);
      setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);
    } else {
      setActiveIndex(0);
    }
  }, [items, open, query, selectedValue]);

  const getScrollElement = useCallback(() => scrollRef.current, []);
  const estimateSize = useCallback(() => ROW_HEIGHT, []);
  const getItemKey = useCallback((index: number) => items[index] ?? String(index), [items]);

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement,
    estimateSize,
    getItemKey,
    overscan: 8,
  });

  // On open (empty query), scroll the selected font into view; while searching, keep the top
  // match at offset 0 instead of pulling the list down to an already-selected lower match.
  useEffect(() => {
    if (!open || items.length === 0) return;
    if (query.trim().length > 0) {
      virtualizer.scrollToOffset(0);
      return;
    }
    const selectedIdx = items.indexOf(selectedValue);
    const frame = requestAnimationFrame(() => {
      if (selectedIdx > 0) {
        virtualizer.scrollToIndex(selectedIdx, { align: "center" });
      } else {
        virtualizer.scrollToOffset(0);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [items, open, query, selectedValue, virtualizer]);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) {
        setDesktopPlacement(resolvePopoverPlacement(anchorRef.current, popoverHeight));
        setQuery("");
        bumpSearchResetKey();
      } else {
        setQuery("");
      }
      setOpen(nextOpen);
    },
    [popoverHeight],
  );

  const initialOpenRef = useRef(initialOpen);
  useEffect(() => {
    if (!initialOpenRef.current) return;
    initialOpenRef.current = false;
    handleOpenChange(true);
  }, [handleOpenChange]);

  const handleToggle = useCallback(() => {
    handleOpenChange(!open);
  }, [handleOpenChange, open]);

  const handlePick = useCallback(
    (value: string) => {
      setOpen(false);
      if (value === DEFAULT_FONT_VALUE) {
        onSelect("");
        return;
      }
      if (requireMonospace && !isMonospaceFamily(value)) {
        toast.error(t("settings.appearance.fonts.notMonospaceToast", { font: value }));
        return;
      }
      onSelect(value);
    },
    [onSelect, requireMonospace, t, toast],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardInputEvent): boolean => {
      if (items.length === 0) return false;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        const next = activeIndex < items.length - 1 ? activeIndex + 1 : 0;
        setActiveIndex(next);
        virtualizer.scrollToIndex(next, { align: "auto" });
        return true;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        const next = activeIndex > 0 ? activeIndex - 1 : items.length - 1;
        setActiveIndex(next);
        virtualizer.scrollToIndex(next, { align: "auto" });
        return true;
      }
      if (event.key === "Enter") {
        const chosen = items[activeIndex];
        if (chosen !== undefined) {
          event.preventDefault();
          handlePick(chosen);
          return true;
        }
      }
      return false;
    },
    [activeIndex, handlePick, items, virtualizer],
  );

  const keyboard = useMemo<SheetKeyboard>(
    () => ({
      keys: PICKER_KEYS,
      onKeyDown: handleKeyDown,
    }),
    [handleKeyDown],
  );

  const activeOptionId =
    activeIndex >= 0 && activeIndex < items.length
      ? `${optionIdPrefix}-opt-${activeIndex}`
      : undefined;

  const header = useMemo<SheetHeader>(
    () => ({
      title,
      search: {
        onChange: setQuery,
        placeholder: t("settings.appearance.fonts.searchPlaceholder"),
        autoFocus: true,
        resetKey: searchResetKey,
        role: "combobox",
        ariaExpanded: true,
        ariaControls: listboxId,
        ariaActiveDescendant: activeOptionId,
      },
    }),
    [activeOptionId, listboxId, searchResetKey, t, title],
  );

  const sizeStyle = size === "sm" ? styles.triggerSm : styles.triggerMd;
  const triggerStyle = useMemo(() => [styles.triggerBase, sizeStyle], [sizeStyle]);

  const triggerPreviewSpanStyle = useMemo<CSSProperties>(
    () => ({
      ...PREVIEW_SPAN_BASE_STYLE,
      fontFamily: displayFontFamily(displayLabel),
    }),
    [displayLabel],
  );
  const triggerLabelStyle = useMemo(
    () => [styles.triggerLabel, size === "sm" ? styles.triggerLabelSm : null],
    [size],
  );

  const virtualItems = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();
  const virtualContentStyle = useMemo<CSSProperties>(
    () => ({ width: "100%", position: "relative", height: totalSize }),
    [totalSize],
  );
  const virtualRowStyle = useCallback(
    (start: number): CSSProperties => ({
      ...VIRTUAL_ROW_BASE_STYLE,
      transform: `translateY(${start}px)`,
    }),
    [],
  );
  const defaultBadgeLabel = t("settings.appearance.fonts.defaultBadge");

  return (
    <View ref={anchorRef} collapsable={false} style={styles.anchor}>
      <PressHighlight
        onPress={handleToggle}
        accessibilityRole="button"
        accessibilityLabel={`${accessibilityLabel}: ${displayLabel}`}
        accessibilityState={open ? EXPANDED_STATE : COLLAPSED_STATE}
        style={triggerStyle}
        highlightStyle={styles.triggerHighlight}
      >
        <Text numberOfLines={1} style={triggerLabelStyle}>
          <span data-pfont-preview="" style={triggerPreviewSpanStyle}>
            {displayLabel}
          </span>
        </Text>
        <View style={styles.chevron}>
          <ThemedChevronDown size={controlIconSize[size]} uniProps={mutedIconColorMapping} />
        </View>
      </PressHighlight>
      <Combobox
        options={NO_OPTIONS}
        value=""
        onSelect={noop}
        open={open}
        onOpenChange={handleOpenChange}
        anchorRef={anchorRef}
        header={header}
        keyboard={keyboard}
        desktopPlacement={desktopPlacement}
        desktopMinWidth={POPOVER_MIN_WIDTH}
        desktopLockWidth
        desktopFixedHeight={popoverHeight}
        desktopChildrenScrollEnabled={false}
        mobileChildrenScrollEnabled={false}
      >
        {items.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyText}>{t("settings.appearance.fonts.noFontsFound")}</Text>
          </View>
        ) : (
          <div
            ref={scrollRef}
            id={listboxId}
            role="listbox"
            aria-label={title}
            style={SCROLLER_STYLE}
          >
            <div style={virtualContentStyle}>
              {virtualItems.map((virtualRow) => {
                const item = items[virtualRow.index];
                if (item === undefined) return null;
                const isDefault = item === DEFAULT_FONT_VALUE;
                const family = isDefault ? defaultFamily : item;
                return (
                  <div key={virtualRow.key} style={virtualRowStyle(virtualRow.start)}>
                    <FontOptionRow
                      id={`${optionIdPrefix}-opt-${virtualRow.index}`}
                      item={item}
                      family={family}
                      isDefault={isDefault}
                      defaultBadgeLabel={defaultBadgeLabel}
                      selected={item === selectedValue}
                      active={virtualRow.index === activeIndex}
                      onSelect={handlePick}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Combobox>
    </View>
  );
}

const styles = StyleSheet.create((theme) => {
  const geometry = createControlGeometry(theme);
  return {
    anchor: {
      flexShrink: 1,
      maxWidth: 280,
    },
    // The label grows to push the chevron to the end, so the trigger reads as a control and not as
    // a hand-rolled settings row.
    triggerBase: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing[2],
      borderWidth: 1,
      borderColor: theme.colors.borderAccent,
      backgroundColor: "transparent",
      minWidth: 160,
      maxWidth: 280,
    },
    triggerSm: geometry.buttonSm,
    triggerMd: geometry.buttonMd,
    triggerHighlight: {
      backgroundColor: theme.colors.surface2,
    },
    triggerLabel: {
      flexGrow: 1,
      flexShrink: 1,
      color: theme.colors.foreground,
      ...geometry.buttonTextMd,
    },
    triggerLabelSm: geometry.buttonTextSm,
    chevron: {
      transform: [{ translateY: 1 }],
    },
    // The label takes the free width, which puts the trailing mark at the end.
    optionRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing[2],
      height: ROW_HEIGHT,
      paddingHorizontal: theme.spacing[2],
      borderRadius: theme.borderRadius.md,
    },
    optionHighlight: {
      backgroundColor: theme.colors.surface2,
    },
    optionActive: {
      backgroundColor: theme.colors.surface2,
    },
    optionLabel: {
      flex: 1,
      minWidth: 0,
      fontSize: theme.fontSize.base,
      lineHeight: 18,
      color: theme.colors.foreground,
    },
    optionTrailing: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing[1.5],
      flexShrink: 0,
    },
    defaultBadge: {
      fontSize: theme.fontSize.sm,
      color: theme.colors.foregroundMuted,
      opacity: 0.75,
    },
    emptyState: {
      paddingVertical: theme.spacing[4],
      paddingHorizontal: theme.spacing[3],
      alignItems: "center",
      justifyContent: "center",
    },
    emptyText: {
      fontSize: theme.fontSize.base,
      color: theme.colors.foregroundMuted,
    },
  };
});
