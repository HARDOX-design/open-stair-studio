# OpenAEC Stylebook in Open Stair Studio

The OpenAEC Stylebook version 0.4 is the brand reference. The desktop shell uses the denser OpenAEC Blueprint 2026.45.0 component specification, which is already part of the application. This keeps the title bar, ribbon, document tabs and panels consistent with Open Frame Studio. The Stylebook's 16 px web body text and 40 px page heading are intended for documents and web pages; the Blueprint desktop tokens govern the compact editing shell.

| Stylebook requirement | Implementation |
| --- | --- |
| Construction Amber `#D97706`, Deep Forge `#36363E` | Official `--oa-brand-*` tokens in `public/blueprint/openaec-tokens.css`. Interactive contrast uses the theme-specific `--oa-accent-text`. |
| Inter, Space Grotesk, JetBrains Mono | Self-hosted WOFF2 fonts loaded by `src/style.css`; the shell uses the Blueprint font variables. |
| OpenAEC identity | The official transparent OpenAEC symbol appears in the title bar. The Windows application icon remains the product-specific stair symbol. |
| Desktop title bar, ribbon, panels, canvas, status bar | Blueprint component assets and `src/style.css`; keyboard and sizing tested by `scripts/verify-blueprint-shell.py`. |
| Light, dark, Blueprint and high-contrast themes | The original Blueprint theme tokens; custom CAM and engineering controls use semantic colors rather than fixed light-theme colors. |
| Text contrast | `scripts/verify-stylebook-ui.py` checks the brand tokens, fonts, symbol load and at least 4.5:1 contrast for principal text, secondary text, error and accent text on the panel in five themes. |

The symbol is copied unmodified from `OpenAEC-Foundation/OpenAEC-style-book`, `brandbook/assets/logo/svg/openaec-symbol-transparent.svg`, revision `dfdcd415b26604081b1699560621d3e9ae7ea6bf`, under [CC BY-SA 4.0](https://github.com/OpenAEC-Foundation/OpenAEC-style-book/blob/main/LICENSE). See the [official Stylebook](https://github.com/OpenAEC-Foundation/OpenAEC-style-book/blob/main/brandbook/DESIGN-SYSTEM.md) and [desktop layout specification](https://github.com/OpenAEC-Foundation/OpenAEC-style-book/blob/main/brandbook/LAYOUTS.md).

Run the browser checks against `npm run dev -- --port 5198 --strictPort`:

```powershell
uv run --python 3.12 --with playwright python scripts/verify-stylebook-ui.py http://127.0.0.1:5198
uv run --python 3.12 --with playwright python scripts/verify-blueprint-shell.py http://127.0.0.1:5198
```
