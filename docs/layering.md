# Dashboard layering contract

Every overlay in the Staff Portal is stacked from **one** documented hierarchy.
Nothing invents a component-local `z-index`; new overlays register with the
shared manager (`src/components/ui/overlay-manager.tsx`) or use a constant
exported from it.

| Layer | Value | Owns |
| --- | --- | --- |
| Page content | `0 – 99` | Cards, tables, sticky in-page headers. |
| Docked shell chrome | `100 – 899` | Sidebar, top bar, mobile nav, back-to-top. |
| Managed overlays | `1 000 → 1 000 000 000` | Every dialog, popover, select menu, tooltip surface and the search palette. |
| Toast viewport | `1 000 010 000` (`TOAST_Z_INDEX`) | Transient notifications; must stay readable above an open dialog. |
| Impersonation frame | `2 147 483 647` (`IMPERSONATION_INDICATOR_Z_INDEX`) | Non-interactive outline that frames the whole dashboard, including active UI. |

## How managed overlays are ordered

`computeOverlayZIndex(rootOrder, depth, sequence, requested?)` composes a single
number:

```
zIndex = min(MAX_INTERACTIVE_OVERLAY_Z_INDEX, 1000 + rootOrder * 1e6 + depth * 1e4 + sequence)
```

* **rootOrder** — incremented for each independent overlay root (a dialog opened
  from the dashboard, for example). A newer root is always above an older one.
* **depth** — nesting inside that root. A select menu opened from inside a dialog
  is `parent.depth + 1`, so it always paints above its own parent.
* **sequence** — arrival order, so siblings opened in the same layer keep a
  stable order.

A requested z-index (used by surfaces that must sit at a fixed place, like the
search palette) is respected but still clamped to the interactive ceiling.

## Rules

1. **Never** add a raw `z-[…]` utility to a new overlay. Register it instead.
2. Escape, Tab trapping and outside-pointer handling belong to the **topmost**
   registered entry only — the manager owns the listeners, not the component.
3. Toasts sit above dialogs because a renewal result must be visible while a
   dialog is open, but the viewport is `pointer-events-none` so it can never
   swallow input; only the cards themselves are interactive.
4. The impersonation frame stays above everything because it frames the product
   from the outside; it is `aria-hidden` and `pointer-events-none`.
5. Anything that must outrank the interactive ceiling is a product-wide frame,
   not a control — talk about it before adding it.

## Modal surface

`src/components/ui/modal.tsx` is the single dialog surface. It provides:

* a consistent X close button in the top-right corner (keyboard reachable,
  labelled, ≥40 px touch target, correct at every breakpoint),
* fixed header and footer with a single scrolling body (no nested page scroll),
* dynamic sizing: `max-width` per size plus a `dvh` height cap, so phones,
  landscape and short windows keep every control reachable,
* entry/exit animation that is suppressed under reduced motion,
* focus moved into the panel on open and restored to the trigger on close,
* body scroll locking that is reference-counted across nested dialogs.
