# DESIGN.md — In-Route Cockpit Design System

> **Scope:** Authoritative UI specification for the **In-Route Cockpit** (`direction-eval` frontend). Primary job: **Split-Mode Evaluation Bench** (desktop `>=1280px` dual-side workspace with one-click **In-Cabin Focus** mode `F`), built on React 19, Tailwind v4, `@ui-sdk/react`, Framer Motion, Vaul, Leaflet, Geist Variable, and `@number-flow/react`.

---

## 1. Surfaces & Depth

The Leaflet map occupies Layer 0 (`100%` viewport behind chrome). Never stack two translucent surfaces on top of each other.

| Layer | Role | Surface Token | Border & Shadow | Blur |
| :--- | :--- | :--- | :--- | :--- |
| **L0 — Canvas** | Full-bleed `NavigationMap` (`bg-background`) | `#0d1015` (`--background`) | None | None |
| **L1 — Solid Chrome** | `CockpitHeader`, mobile bottom `nav`, `Dialog` / `Command`, `VaulDrawer`, Leaflet popups | `#14181f` (`--card`) / `#181d26` (`--popover`) | `1px solid rgba(255,255,255,0.1)` (`--border`) | None |
| **L2 — Translucent HUD** | Floating Left/Right panels, `CockpitHUDCluster`, map toolbar & legend, `RecommendationCard` | `rgba(20, 24, 31, 0.94)` (`--panel-bg`) | `1px solid var(--border)` + `--panel-shadow` (`0 12px 32px -8px rgba(0,0,0,0.72)`) | `backdrop-filter: blur(12px)` |
| **L3 — Recessed Inset** | Inputs, segmented tracks, log box, metric wells inside L1/L2 | `#0d1015` (`--background`) or `#1d232d` (`--secondary`) | `1px solid var(--border)` or `--input` (`#525b68`) | None |
| **L4 — Modal Scrim** | `Command` (`⌘K`) backdrop only | `rgba(0, 0, 0, 0.65)` | — | `blur(4px)` |

- **Non-blocking panels use offset + translucency without a scrim**; only modal dialogs (`⌘K`) dim the background.
- **Reduced transparency / high contrast:** Under `@media (prefers-reduced-transparency: reduce)` or `(prefers-contrast: more)`, drop `backdrop-filter`, raise `--panel-bg` to solid `#14181f`, and strengthen `--border` to `rgba(255, 255, 255, 0.22)`.

---

## 2. Color Roles, Contrast & Semantic States

All text and active icons must meet **>= 4.5:1** contrast (`>= 3:1` for large HUD numerals and map strokes). **Never use violet or lavender** anywhere in UI chrome, gradients, or accents.

### Core Palette Tokens (`index.css`)
- **Primary Action / Active Focus:** `--primary: #14b8a6` (teal-500), `--primary-foreground: #042f2e`, focus ring `--ring: #2dd4bf`.
- **Foregrounds:** `--foreground: #f3f6fa`, `--secondary-foreground: #e5ebf3`, `--muted-foreground: #9ca6b4` (minimum secondary text tone on dark panels).

### Geospatial & Telemetry Semantic Map
| Domain Signal | Token / Hex | Usage |
| :--- | :--- | :--- |
| **Baseline Route (`S → D`)** | `#38bdf8` (`--chart-2`) | Initial route polyline & baseline state indicator |
| **Detour Leg 1 (`C_t → POI`)** | `#14b8a6` (`--primary`) | Active waypoint approach polyline & primary CTAs |
| **Detour Leg 2 (`POI → D`)** | `#10b981` (`--chart-4`) | Return leg to terminal `D`, `INV-*` **pass** state, `D` integrity intact |
| **Origin `S` / Destination `D`** | Emerald `#059669` / Rose `#e11d48` | Map markers (`S` / `D`) and inline combobox status dots |
| **Warning / Lockout / Coverage** | `#f59e0b` (`--chart-3`) | `d_min` readout, out-of-coverage bbox/badge, snap connector (`#fbbf24` dashed), NHTSA `> 8 km/h` lockout, WS `connecting` / `429` |
| **Danger / Braking Zone / Error** | `#f43f5e` (`--destructive`) | `d_min` braking circle (`fillOpacity: 0.14`), missed-waypoint banner, WS `error` / `offline`, `INV-*` **fail** |

### Truthful State Rules
- **No fake-green invariants:** `INV-1/2/3/5` cards reflect live state (`neutral` when idle/unverified, `emerald` only when verified for the active route/plan, `rose` on violation).
- **WebSocket status:** Distinguish `connected` (teal), `connecting` (amber), and `disconnected` / `error` (rose with explicit **Retry** trigger), visible across all viewport sizes.
- **Out-of-coverage & empty states:** Render OSM coverage bbox on map when picking or out-of-coverage, with a 1-click recovery action back to default corridor endpoints.

---

## 3. Typography Hierarchy & Tabular Telemetry

- **Font Stack:** `'Geist Variable', sans-serif` (`@fontsource-variable/geist`) with `font-feature-settings: "cv02", "cv03", "cv04", "cv11"`. Reserve `font-mono` strictly for coordinates, snap offsets, timestamps, `INV-*` codes, and `<kbd>` hints.
- **Optical Sizing & Tracking:**
  - **Primary HUD Metric** (`km/h`): `20px–24px`, `font-semibold`, `line-height: 1`, `letter-spacing: -0.02em`.
  - **Secondary Telemetry** (`heading°`, `d_min`, `Δt`, `utility`, `%`): `13px–14px`, `font-semibold`, `line-height: 1.2`.
  - **Panel Headings & Labels:** `13px`, `font-semibold`, `line-height: 1.35`, tracking `0`.
  - **Body, Controls & Log Entries:** `13px`, `font-normal`/`medium`, `line-height: 1.45`.
  - **Compact Status Badges / Micro-labels:** `11px` minimum (never smaller), `letter-spacing: 0.02em`.
- **Tabular Numbers:** Every live numeric readout **must** set `tabular-nums` and render via `<MetricNumber />` (`@number-flow/react` with `respectMotionPreference`) so 1Hz–60fps updates never shift neighboring controls.

---

## 4. Spacing, Radii & Layout Discipline (Anti-Slop)

- **Base Grid:** `4px` (`--ui-spacing: 0.25rem`). Standard panel padding is `16px` (`p-4`), inner control gaps `8px–12px`.
- **Single Radius Scale:**
  - Panels, floating cards, dialogs: `12px` (`var(--radius)` / `rounded-xl`).
  - Buttons, inputs, segments, log wells: `8px` (`var(--radius-sm)` / `rounded-lg`).
  - Micro-badges / `<kbd>`: `6px` (`rounded-md`).
- **Touch & Click Targets:** Every interactive control uses `min-h-11` (`44px`, `--tap-target`), including Leaflet zoom controls (`44×44px`), with `>= 8px` spacing between adjacent hit targets.
- **Anti-Slop Structural Rules:**
  1. **Max 2 boxes deep:** Panels contain flat sections separated by `1px divide-border`—never wrap cards inside cards inside cards.
  2. **One canonical home per metric:** `S → D` names, `d_min`, trip state, and TTS text appear in **one** primary location at a time (no echoing the same value across Header, Left Panel, HUD, and Audit).
  3. **Above-the-fold priority (Left Panel):** Drive controls (`Play/Pause/Reset`) and Quick Stop triggers (`[1–4]`) sit at the top of the evaluation panel; Route setup and TTS sit cleanly below without burying core test actions.
  4. **Zero overlay collisions:**
     - Map Legend starts **collapsed** by default behind its toolbar toggle.
     - Desktop (`>=1280px`): Left Panel (`364px`), Right Audit (`336px`), `CockpitHUDCluster` (bottom-center of the remaining map viewport), and `RecommendationCard` occupy disjoint zones with `>= 12px` clearance from Leaflet zoom controls.
     - Mobile (`<1024px`): Single compact header strip, `VaulDrawer` sheet above the `56px` bottom nav, and `RecommendationCard` docked cleanly without covering the map toolbar or bottom nav.

---

## 5. Interaction & Motion Principles

- **Instant Pointer-Down Feedback:** Interactive buttons respond on press (`active:scale-[0.985]` / `100ms ease-out`), never waiting for release. Remove artificial waits on local controls; debounce only remote `/api/v1/places/search` (`280ms`).
- **Sub-300ms State Transitions:** Hover, color, border, and segmented-indicator transitions complete in `150ms–220ms` using `cubic-bezier(0.2, 0.8, 0.2, 1)`.
- **Interruptible Springs for Overlays & Sheets:**
  - `RecommendationCard` and panel toggles use critically damped Framer Motion springs (`type: 'spring', bounce: 0, duration: 0.28`) so rapid dismiss/re-trigger redirects smoothly from the live on-screen transform without overshoot.
  - Mobile `VaulDrawer` tracks pointer `1:1` with velocity handoff and momentum projection across snap points (`[0.16, 0.58, 0.92]`).
  - **Symmetric paths:** Overlays enter and exit along the same axis; never lock input during animations.
- **Signal-Driven Ambient Motion Only:**
  - `.animate-voice-wave-*` pulses **only** while TTS speech/notification playback is active (`isSpeaking` / `isReplaying`), never continuously during driving.
  - NHTSA Speed-Lockout (`effectiveSpeedMps > 2.222` ≡ **`> 8 km/h`**) locks manual text entry and displays the accurate `> 8 km/h` label while keeping `[1–4]` single-tap actions and `Enter`/`Esc`/`C` hotkeys instant.
- **Reduced Motion (`prefers-reduced-motion: reduce`):**
  - Replace spring/slide motion with `<= 180ms` opacity cross-fades (`transform: none`).
  - Disable all infinite animations (`.pulse-geofence`, `.animate-radar-beacon`, `.animate-voice-wave-*`) and preserve `respectMotionPreference` on `<MetricNumber />`.
