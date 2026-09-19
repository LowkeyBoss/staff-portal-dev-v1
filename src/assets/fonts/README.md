# Bundled portal fonts

These are the real Inter and Sora font assets used by `src/app/layout.tsx` through
`next/font/local`. No font service, download script, npm font package, or Python
installation is needed to build or run the application.

## Typography and provenance

| Asset | Upstream font | Exposed weights/style |
|---|---|---|
| `Inter-Variable.woff2` | Inter 4.001 (`git-66647c0bb`) | Normal, variable 100–900 |
| `Sora-Variable.woff2` | Sora 2.000 | Normal, existing 500/600/700 faces |

- [Inter source](https://github.com/google/fonts/blob/0b58fb370093f9a9f4ff785d94405710b79de67c/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf)
  from `google/fonts` revision `0b58fb370093f9a9f4ff785d94405710b79de67c`.
- [Sora source](https://github.com/google/fonts/blob/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/sora/Sora%5Bwght%5D.ttf)
  from `google/fonts` revision `a926665019d3f7f25c8b1212cecbfa871e70de82`.

The original Google Fonts requests expose only Inter's `wght` axis, with optical
size fixed at its default of 14. The bundled Inter file preserves that behavior
instead of introducing automatic optical-size changes. Its variable weight axis
remains intact. Sora's variable font file is shared by the three existing weight
faces; no new Sora weights are exposed in the layout.

Full upstream character coverage is retained (2,849 Inter code points and 378
Sora code points), including non-Latin characters supported by those fonts. The
previous `subsets: ["latin"]` option controlled preloading, not all available
characters. No glyphs or OpenType features were deliberately removed.

Both fonts retain `display: "swap"`, the existing `--font-inter` / `--font-sora`
CSS variables, and Next's local-font fallback adjustment. Application styles,
font-feature settings, and all dashboard components are unchanged.

## Licenses

Both fonts are distributed under **SIL Open Font License 1.1**. The complete
upstream copyright/license notices are included alongside the fonts. Their
wording is preserved; trailing whitespace has been normalized:

- `Inter-OFL.txt`: Copyright 2020 The Inter Project Authors
  (https://github.com/rsms/inter).
- `Sora-OFL.txt`: Copyright 2019 The Sora Project Authors
  (https://github.com/sora-xor/sora-font).

The font files retain their embedded naming/license metadata. WOFF2 conversion
and Inter's default optical-axis instantiation are documented here; no typeface
redesign was performed.

## Asset reproduction (maintenance only, not a build step)

The files were generated once from the above pinned upstream TTFs using Python
3.11, fontTools **4.60.1**, and Brotli **1.2.0**. Download the original files into
an isolated working directory as `Inter.ttf` and `Sora.ttf`, preserve their
licenses, and run the following with those tools installed:

```python
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

for family in ["Inter", "Sora"]:
    font = TTFont(f"{family}.ttf", recalcTimestamp=False)
    if family == "Inter":
        font = instantiateVariableFont(font, {"opsz": 14}, inplace=True)
    font.flavor = "woff2"
    font.save(f"{family}-Variable.woff2")
```

Using `recalcTimestamp=False` retains upstream timestamps for reproducibility.
Do not put this conversion/download in `postinstall` or the deployment build.

### SHA-256 checksums

| File | SHA-256 |
|---|---|
| Upstream `Inter.ttf` | `29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031` |
| Upstream `Sora.ttf` | `84ff7096ae3ec6c8be47d906d1a0ba4de7f2ce78c615275c77301964a316e16c` |
| `Inter-Variable.woff2` | `b30dd38f082a2881ab101fae208a027706103f0f0cb73fccd0e73218258da5a6` |
| `Sora-Variable.woff2` | `0e65a6701cc0d013c8fed9904787fdbf64dd9014c4c0736f7c732eb978a528a7` |
