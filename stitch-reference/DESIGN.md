---
name: Institutional Forex Terminal
colors:
  surface: '#051424'
  surface-dim: '#051424'
  surface-bright: '#2c3a4c'
  surface-container-lowest: '#010f1f'
  surface-container-low: '#0d1c2d'
  surface-container: '#122131'
  surface-container-high: '#1c2b3c'
  surface-container-highest: '#273647'
  on-surface: '#d4e4fa'
  on-surface-variant: '#c2c6d6'
  inverse-surface: '#d4e4fa'
  inverse-on-surface: '#233143'
  outline: '#8c909f'
  outline-variant: '#424754'
  surface-tint: '#adc6ff'
  primary: '#adc6ff'
  on-primary: '#002e6a'
  primary-container: '#4d8eff'
  on-primary-container: '#00285d'
  inverse-primary: '#005ac2'
  secondary: '#4cd7f6'
  on-secondary: '#003640'
  secondary-container: '#03b5d3'
  on-secondary-container: '#00424e'
  tertiary: '#4edea3'
  on-tertiary: '#003824'
  tertiary-container: '#00a572'
  on-tertiary-container: '#00311f'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#d8e2ff'
  primary-fixed-dim: '#adc6ff'
  on-primary-fixed: '#001a42'
  on-primary-fixed-variant: '#004395'
  secondary-fixed: '#acedff'
  secondary-fixed-dim: '#4cd7f6'
  on-secondary-fixed: '#001f26'
  on-secondary-fixed-variant: '#004e5c'
  tertiary-fixed: '#6ffbbe'
  tertiary-fixed-dim: '#4edea3'
  on-tertiary-fixed: '#002113'
  on-tertiary-fixed-variant: '#005236'
  background: '#051424'
  on-background: '#d4e4fa'
  surface-variant: '#273647'
typography:
  headline-xl:
    fontFamily: Inter
    fontSize: 32px
    fontWeight: '600'
    lineHeight: 40px
    letterSpacing: -0.02em
  headline-xl-mobile:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
    letterSpacing: -0.015em
  headline-lg:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
    letterSpacing: -0.015em
  headline-lg-mobile:
    fontFamily: Inter
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
    letterSpacing: -0.005em
  body-lg:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 22px
    letterSpacing: 0em
  body-md:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
    letterSpacing: 0em
  body-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 16px
    letterSpacing: 0.01em
  label-lg:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: 0.01em
  label-md:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: '600'
    lineHeight: 14px
    letterSpacing: 0.03em
  label-sm:
    fontFamily: Inter
    fontSize: 10px
    fontWeight: '600'
    lineHeight: 12px
    letterSpacing: 0.04em
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  gutter: 0.5rem
  gutter-mobile: 0.25rem
  margin: 1rem
  margin-mobile: 0.5rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 0.75rem
  space-lg: 1rem
  space-xl: 1.5rem
---

## Brand & Style

This design system establishes an institutional-grade algorithmic trading environment built for professional FX strategists, portfolio risk desks, and quantitative analysts. The visual tone projects absolute operational discipline, data density, and quiet computational authority. 

Drawing from modern high-performance interfaces, the aesthetic balances the density of enterprise market terminals with the refined micro-interactions and typographic rigor of modern software craft. The interface avoids speculative retail gimmicks, garish glow filters, and distracting decorative motion. Every pixel serves situational awareness, rapid parsing of currency pairs, predictive AI confidence intervals, and immediate execution safety. 

Key attributes:
- **Discipline & Clarity**: Deep layered charcoal surfaces eliminate visual fatigue over multi-hour market sessions.
- **Architectural Rigor**: 1px structural hairline divisions organize high volumes of live streaming telemetry into digestible visual planes.
- **Predictive Restraint**: AI-generated indicators, macro sentiment shifts, and execution vectors are rendered with surgical vector precision rather than visual noise.

## Colors

The color palette is engineered strictly for dark-first terminal operations. Surfaces are stratified through deep navy and charcoal steps to maintain distinct visual planes without depending on aggressive drop shadows.

### Palette Architecture
- **Canvas & Base Ground**: `#0B0F17` anchors the global viewport, with `#111827` and `#1A2234` providing structural canvas zones.
- **Surface Containers**: Tiered panels sit on `#151D2A` (secondary modules) and `#1E293B` (elevated cards, inspect drawers, popovers).
- **Hairline Dividers**: Micro borders (`#1E293B` default, `#334155` hover/focused) define boundaries with absolute 1px crispness.
- **Primary & AI Intelligence**: Electric Blue (`#3B82F6`) drives focus, primary commitments, and interactive controls. Cyber Cyan (`#06B6D4`) is reserved exclusively for AI insights, predictive trend bands, neural confidence intervals, and automated model triggers.
- **Directional Market Tokens**:
  - **Bullish / Profit**: Deep institutional emerald (`#10B981`, muted `#059669`) provides unambiguous upward sentiment without overwhelming surrounding data.
  - **Bearish / Drawdown**: Disciplined crimson (`#EF4444`, dark `#DC2626`) signals downside risk and stop triggers.
  - **Warning & Delta Risk**: Amber gold (`#F59E0B`) highlights slippage thresholds, high-impact economic calendar events, and execution warnings.
- **Data & Typography Shades**: Primary labels and live telemetry read in `#F8FAFC`. Secondary parameters render in `#CBD5E1` and `#94A3B8`, with disabled or structural markers muted down to `#64748B`.

## Typography

The typography strategy leverages `Inter` across all structural UI hierarchies, ensuring maximum legibility at dense scale. Tabular figures (`tnum`) must be forced across all instances displaying quotes, pip deltas, order sizes, order book depths, and execution timecodes.

Guidelines:
- **Numerical Alignment**: Numeric indicators, currency ratios (e.g., `EUR/USD`), leverage multiples, and P&L streams must always activate OpenType tabular numbers (`font-variant-numeric: tabular-nums`) to prevent horizontal jitter during millisecond-frequency price updates.
- **Hierarchy & Case**: Section tags, status indicators, and column headers use `label-md` or `label-sm` set in uppercase with slight positive letter spacing (`0.03em` to `0.04em`) to establish visual boundaries without heavy weights.
- **Scanning Density**: Body copy sits intentionally between 12px and 13px to preserve spatial efficiency across dual-monitor and wide-screen institutional desk setups.

## Layout & Spacing

The layout model uses a multi-pane, flexible workstation architecture. The viewport operates as a complete operational grid, maximizing usable screen surface and eliminating extraneous outer margins.

### Multi-Pane Dock System
- **Desktop Grid (1440px+)**: Multi-column tiled layout consisting of a condensed icon/nav bar (48px fixed), collapsable market watchlist panel (280px–340px), flexible charting engine & AI strategy workspace (fluid 1fr), and a dedicated order execution/risk blotter drawer (320px–380px).
- **Tablet (768px - 1439px)**: Workspace reduces to a split canvas with slide-over drawers for order ticket submission and blotters. Watchlists collapse to horizontal ticker rails.
- **Mobile (<768px)**: Segmented tab navigation (`Watchlist`, `Chart`, `Signals`, `Orders`). Panes scale to 100% width with condensed margins (`0.5rem`).

### Spacing Philosophy
- Consistent 4px and 8px base units govern module internals. Data cells and control rows utilize compact `space-xs` and `space-sm` vertical padding to ensure maximum observable rows per scroll view.
- Outer borders between panes collapse into single 1px hairline rules without floating gap separation.

## Elevation & Depth

Visual hierarchy is maintained through disciplined tonal layering and hairline structural borders rather than ambient blur shadows.

- **Level 0 (Canvas Base)**: `#0B0F17` — Global workspace backcloth and chart view background.
- **Level 1 (Docked Panels & Data Tables)**: `#111827` with a 1px continuous border of `#1E293B`.
- **Level 2 (Active Cards, Metric Tiles & Inputs)**: `#151D2A` with `#1E293B` borders. On hover or selection, the border advances to `#334155`.
- **Level 3 (Overlays, Context Menus, Tooltips & Execution Modals)**: `#1E293B` surface with a 1px border of `#334155` and a tight, low-diffusion perimeter shadow (`0px 4px 12px rgba(0, 0, 0, 0.45)`).
- **Interactive State Depth**: High-priority AI triggers and affirmative action triggers feature a hairline cyan or blue border accent (`#06B6D4` / `#3B82F6`) paired with a concentrated 1px inner inset glow rather than wide outer halos.

## Shapes

The design uses tight, controlled corners (Level 1: 0.25rem / 4px base radius) to maintain structural density and align with financial terminal aesthetics.

- **Buttons, Text Inputs, and Select Boxes**: Styled with a 4px corner radius (`0.25rem`), reinforcing a crisp, functional silhouette.
- **Containers & Chart Panels**: 4px radius on floating modules, or completely square (0px) when flush against adjacent dock borders.
- **Status Pills & Probability Tags**: 4px radius (`rounded`) with ultra-compact internal padding (`0.125rem 0.375rem`), avoiding bulbous rounded pills to keep numeric data structurally aligned with table grid columns.
- **Dividers & Splitters**: Crisp 1px geometric rules with zero softening at terminals.

## Components

### Buttons & Interactive Controls
- **Primary Execution**: `#3B82F6` solid fill, `#FFFFFF` text, 4px radius. Height: 32px (compact terminal standard) or 36px (primary trade trigger). Active state uses `#2563EB`.
- **AI Action / Copilot**: `#06B6D4` with 10% opacity cyan tint background, `#06B6D4` text, 1px border of `#06B6D4` at 40% opacity.
- **Order Buy / Long**: `#10B981` solid, high-contrast white text.
- **Order Sell / Short**: `#EF4444` solid, high-contrast white text.
- **Secondary / Ghost**: Transparent background, 1px border in `#1E293B`, `#CBD5E1` text. On hover: border `#334155`, background `#151D2A`.

### Status Indicators & Signal Chips
- Height: 20px. Font: `label-sm` with tabular numerals.
- **Bullish Signal**: `#10B981` at 10% background, 1px border `#10B981` at 25%, `#34D399` text.
- **Bearish Signal**: `#EF4444` at 10% background, 1px border `#EF4444` at 25%, `#F87171` text.
- **AI Confidence Gauge**: `#06B6D4` at 10% background, paired with a miniature 3-bar confidence glyph and percentage readout in cyan.

### Tables & Execution Blotters
- **Header Row**: Height: 28px, background `#111827`, text `#64748B`, uppercase `label-sm`, bottom border 1px `#1E293B`.
- **Data Rows**: Height: 32px, alternating or flat `#0B0F17` background with 1px border-bottom `#151D2A`. Cell hover state shifts to `#151D2A`.
- **Numeric Cells**: Right-aligned, tabular lining numbers, color-coded by positive/negative yield.

### Form Inputs & Order Steppers
- Background: `#111827`, border: 1px `#1E293B`, radius: 4px.
- Height: 32px. Text: `body-md` in `#F8FAFC`.
- Focus State: 1px border `#3B82F6`, without native browser outline rings.
- Suffix / Addon Badges (e.g., `LOTS`, `PIPS`, `USD`): Styled in `#64748B`, placed inline with right padding.

### Metric Tiles & Strategy Cards
- Background: `#151D2A`, border: 1px `#1E293B`, padding: `0.75rem`.
- Structure: Micro-header (`label-sm`, `#94A3B8`) paired with primary value display (`headline-md`, tabular nums, `#F8FAFC`) and inline pip/percentage delta tag.