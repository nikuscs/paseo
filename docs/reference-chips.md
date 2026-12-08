# Reference chips

A reference chip is how Paseo shows a thing a message points at: a file, folder, pasted image, skill, command, model, agent, profile, project, workspace or plugin entry. It reads as the words around it: an icon (or a tiny thumbnail preview for a pasted image), then the name in the colour of its kind, with no box. The same chip appears in the composer, in sent messages and in replies, on every platform. Web links (`https://…`) stay plain links.

Everything lives in `packages/app/src/reference-chip/`. Add a kind or change a chip there, never in the surface that shows it.

| Piece                        | Owns                                                                                                                                                           |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `describe.ts`                | Which reply links are references and the chip each shows. A recognized path shows its file name and line (`chip.tsx:21`); a Markdown link keeps its own words. |
| `icon.tsx`                   | The icon per kind. Files use the [material file icons](file-icons.md); models and agents use their provider's mark; images use `image-preview.tsx`.            |
| `custom-icon.tsx`            | A badge's `customIcon` (emoji, Lucide name or validated SVG), which replaces the kind's icon. Emoji draw as a `<span>` in web prose.                           |
| `image-preview.tsx`          | Inline thumbnail preview and attachment lookup for pasted image chips in the composer and sent messages.                                                       |
| `chip.tsx`                   | The chip as a view, for the composer and sent messages. The iOS composer draws a snapshot of it.                                                               |
| `actions.ts`                 | Which chips have right-click / long-press actions (copy path, copy agent ID, copy workspace path).                                                             |
| `chip-menu.tsx`              | Shared context menu for actionable chips in replies, sent messages and the web composer.                                                                       |
| `inline-chip.web.tsx`        | The chip inside a web reply's prose.                                                                                                                           |
| `reference-pills.native.tsx` | Label and icon for each native reply chip.                                                                                                                     |
| `snapshots.tsx`              | Skia captures of a chip or its icon as a PNG, for native text that cannot host views.                                                                          |
| `styles/chip-colors.ts`      | One colour per kind and the provider brand colours, per theme.                                                                                                 |

## Colours

Each kind has one hue, taken from the same OKLCH set in both schemes (light at L 0.55, dark at L 0.74). A theme whose surfaces sit too close to a hue moves that hue toward its foreground until it reads as text, 4.5:1 on `surface0`, `surface1` and `surface2`. A model or agent chip takes its provider's brand colour when the provider has one (Claude orange, for example). Providers with a black-and-white mark keep the kind's hue. Regenerate the set rather than nudging one hue.

## Replies

Web and native draw reply chips differently, but both ask `describeLinkReference`, so a link reads the same everywhere.

- **Web.** The link renderer in `components/markdown/renderers.web.tsx` swaps the link's words for `InlineReferenceChip`. It is made of spans, because the library renders paragraphs as `<p>` and a `<p>` cannot hold a `<div>`. Do not wrap anything in it with `withUnistyles`: on web that adds a `display: contents` div. The chip takes its colour from the anchor. The `linkVariants` in `components/markdown/styles.ts` give each kind's links their colour, and the icon draws in `currentColor`.
- **Native.** The library draws each reference link as a pill, a single run with an icon. The `linkVariants` entries pick the pill and its colour by URL pattern: paths, `/commands`, and `paseo-tag:agent|workspace|project|model|profile` (with provider brand colours for branded models). `ReferencePills` finds the reply's links in its source and gives each pill its label and icon through `linkPillContent`. The icon is a PNG snapshot of `ReferenceChipIcon`, because the native text view cannot decode SVG. A pill shows its words until its icon's snapshot lands.
- **Copy.** Copying a selection pastes the words the reply wrote, not the chip's shorter label: the web anchor carries them in `data-paseo-markdown-source-text`.

A `/name` link is a skill chip when the chat's `skillNames` has it, otherwise a command chip. `paseo-tag:plugin/…` links are plugin chips.

The native patterns are regexes the library tries longest first, so a specific kind always beats the catch-all. They have to agree with `describeLinkReference`. A link that matches a pattern but describes as nothing still becomes a pill, with its own words and no icon.

## Composer and sent messages

Composer badges and sent-message badges are the same `ReferenceChip`. Web renders it inside the Tiptap node view (`composer/input/editor.web.tsx`). iOS lays out a snapshot of it as an image in the rich input (`composer/input/editor.ios.tsx`). The Android composer is a plain text input and shows tags as text while typing. Sent messages on Android still show chips.

Plugin decorators ([`addMentionDecorator`](plugins.md#contribute--mentions)) give a chip its `customIcon` at draw time: `ReferenceChip`, `InlineReferenceChip` and `ReferencePills` apply them by `(serverId, badge)`, and `snapshotKey` includes the icon so iOS and native Markdown re-capture when it changes. A badge's own `customIcon` wins. Chips never persist a decorator's icon; only a plugin source's own row stores one.

The chip keeps the composer's line height minus 2px, so it sits inside a line on every platform. `MentionText` lowers it on iOS to centre it on the glyphs.

## Actions

Right-clicking on desktop/web or long-pressing on mobile opens a `ContextMenu` (popover on wide layouts, bottom sheet on compact layouts):

- **Paths** (files and folders): copy path (and copy relative path, plus open/reveal actions in replies).
- **URLs** (in replies): copy link and open actions via `LinkMenu`.
- **Agents**: copy agent ID (and open in Paseo).
- **Workspaces and projects**: copy workspace/project path (and open in Paseo).
