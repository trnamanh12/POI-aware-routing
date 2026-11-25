# Slice 5 Specification: Natural Language Query Parsing & Live API/WebSocket Ingest

## 1. Metadata & Allowed Boundaries
- **Slice ID:** `slice5_transport_ingest`
- **Owner Capability:** Bilingual NLU Query Parsing, Graceful AI Fallback & FastAPI REST/WebSocket Transport
- **Allowed Source Files (Implementer Allowlist):**
  - `services/query_parser.py`
  - `services/gemini_parser.py`
  - `main.py`
- **Contract Test Target:**
  - `tests/contracts/test_slice5_transport_ingest_contract.py`
- **Verification Path:** Brownfield (blind contract test + 100% mutant kill verification)

---

## 2. Behavioral Contracts & Resilience Rules

### 2.1 Deterministic NLU Query Parsing (`TextQueryParser.parse`)
- MUST extract `POICategory` from bilingual (Vietnamese / English) keywords (e.g., `"đổ xăng"` $\to$ `FUEL`, `"trạm sạc"` $\to$ `EV_CHARGING`, `"cà phê"` $\to$ `CAFE`).
- MUST extract `preferred_brands` via word-boundary matching (e.g., `"Petrolimex"`, `"VinFast"`, `"Highlands"`).
- MUST infer `TripContext` (`COMMUTE_RUSH_HOUR` on urgency keywords, `LEISURE_TRIP` on quality/relax keywords).
- MUST parse minute detour constraints (`"dưới 5 phút"` or `"< 10 min"`) into seconds (`300.0`, `600.0`).

### 2.2 Gemini NLU Adapter & Offline Resilience (`GeminiQueryParser`)
- When `api_key` is missing/empty OR when the Gemini client raises an API/network exception, `GeminiQueryParser.parse()` MUST fall back deterministically to `TextQueryParser.parse()` without propagating network failures.
- Model resolution precedence: explicit constructor `model_name` $>$ environment variable (`GEMINI_MODEL` / `GOOGLE_MODEL`) $>$ `DEFAULT_MODEL`.

### 2.3 REST & WebSocket Transport Contracts (`main.py`)
- `POST /api/v1/trip/{trip_id}/waypoint/accept`:
  - Returns `422` when neither `selected_poi` nor `waypoint` is provided.
  - Returns `404` for unknown `trip_id`.
  - Returns `STATE_UPDATE` JSON payload with `terminal_destination_intact == True`.
- `POST /api/v1/trip/{trip_id}/telemetry` and `GET /api/v1/trip/{trip_id}/session`:
  - Return explicit `404` for unknown `trip_id`.
- `WS /api/v1/trip/{trip_id}/ws`:
  - Accepts both wrapped (`{"payload": {"telemetry": ...}}`) and direct (`{"telemetry": ...}`) JSON frames.
  - Emits `STATE_UPDATE` on valid session ticks and structured `{"type": "ERROR", ...}` on unknown `trip_id`.
