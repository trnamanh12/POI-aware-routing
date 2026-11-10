# TỔNG QUAN KIẾN TRÚC, MODULE & FLOW TOÀN BỘ HỆ THỐNG
## Dynamic In-Route POI Recommendation & Multi-Leg Navigation System

---

## 1. Bức Tranh Tổng Quát & Vấn Đề Hệ Thống Giải Quyết

### 1.1 Bài toán cốt lõi (Core Problem)
Trong hệ thống dẫn đường xe ô tô thông minh (In-Cabin Navigation), một tình huống rất phổ biến là:
> **Xe đang di chuyển theo lộ trình đến điểm đích cuối cùng $D$ (Terminal Destination).**  
> Tài xế bất ngờ phát ra một yêu cầu bằng giọng nói hoặc văn bản:  
> *"Tìm cho tôi trạm xăng Petrolimex gần nhất tiện đường"* hoặc *"Tìm quán cà phê có chỗ đỗ xe dưới 5 phút lệch đường"*.

Hầu hết các ứng dụng thông thường sẽ:
1. Tìm các địa điểm theo bán kính hình tròn (Radius Search) xung quanh xe.
2. Hoặc tệ hơn là thay thế điểm đến $D$ bằng địa điểm vừa tìm được, làm mất điểm đến cuối cùng của người lái.
3. Hoặc chỉ đường rẽ vào một địa điểm ngay trước mũi xe khi xe đang chạy $60 - 80\text{ km/h}$, khiến tài xế không kịp phản xạ, phanh gấp hoặc tạt đầu xe khác gây tai nạn.
4. Bỏ qua dải phân cách cứng giữa đường: chỉ đường rẽ trái cắt ngang dải phân cách hoặc ép quay đầu (U-turn) nguy hiểm.

### 1.2 Giải pháp kiến trúc của hệ thống này
Hệ thống giải quyết triệt để các vấn đề trên với các nguyên lý thiết kế:
* **Destination Integrity (Bảo toàn điểm đến cuối cùng):** Đích đến $D$ là bất biến (Immutable Invariant). Mọi phép bổ sung điểm dừng chỉ chèn thêm chặng trung gian: $\text{Leg}_1: C_t \to \text{POI}$ và $\text{Leg}_2: \text{POI} \to D$. Không bao giờ làm mất $D$.
* **Kinematic Look-Ahead Horizon ($d_{\min}$):** Tính toán khoảng cách tối thiểu dựa trên vận tốc tức thời, thời gian phản xạ của tài xế và gia tốc phanh an toàn để loại bỏ các điểm dừng mà xe không thể tiếp cận an toàn.
* **Spatial Corridor Filtering (H3 Hexagonal Grid):** Chỉ xét các POI nằm trong hành lang di chuyển dọc tuyến đường thông qua Uber H3 Spatial Indexing, thay vì quét toàn bản đồ.
* **Edge-Expanded Graph & Turn Penalties:** Đồ thị đường giao thông mở rộng theo cạnh (mỗi đỉnh của đồ thị là một đoạn đường có hướng). Nhờ đó, hệ thống phạt nặng hoặc cấm hoàn toàn các thao tác rẽ trái cắt ngang dòng xe, quay đầu qua dải phân cách cứng.
* **Physical Snapping Invariant:** Định vị điểm dừng tại đúng cổng ra/vào xe chạy thực tế (Access Gate/Driveway), không snap vào tâm hình học (Polygon Centroid) của toà nhà hay khu đất.
* **Multi-Criteria Contextual Utility Ranking:** Tự động cân bằng giữa thời gian lệch tuyến ($\Delta t$), chất lượng (Rating), và thương hiệu ưu tiên (Brand) tùy theo ngữ cảnh (giờ cao điểm, sắp hết xăng, du lịch thư thái).
* **Trip Lifecycle State Machine & Missed-Waypoint Auto-Reroute:** Máy trạng thái quản lý chu kỳ chuyến đi qua Geofence. Nếu tài xế lỡ bỏ qua điểm rẽ vào POI, hệ thống tự động xóa waypoint và tái định tuyến thẳng về $D$, tuyệt đối không bắt tài xế quay đầu ngược lại.

---

## 2. Bản Đồ Modules & Chức Năng Của Từng Thành Phần

Cấu trúc dự án được phân tách theo ranh giới nghiệp vụ rõ ràng:

```text
direction-eval/
├── models/                     # Domain Entities, Value Objects & Data Contracts
│   ├── telemetry.py            # Toạ độ GPS, Vận tốc, Heading, Haversine & Azimuth
│   ├── destination.py          # Điểm đến cuối cùng (Phân biệt Centroid vs Access Gate)
│   ├── poi.py                  # Điểm POI, Phân loại, Giờ mở cửa, Dwell Time Profile
│   ├── graph.py                # Đồ thị giao thông, Cạnh có hướng, Turn Penalties, Cấm rẽ
│   ├── query.py                # TextQuery, TripContext, Request API
│   ├── route.py                # RouteLeg, NavigationPlan, SelectedPOI, Response API
│   └── session.py              # TripState, TripSession, Destination Invariant Check
│
├── services/                   # Business Logic & Core Algorithms
│   ├── gemini_parser.py        # NLU trích xuất ý định tài xế qua Google AI Studio Gemini API
│   ├── query_parser.py         # Bộ phân tích ngôn ngữ tự nhiên dự phòng (Rule-based Regex)
│   ├── spatial_corridor.py     # Lọc hành lang không gian H3 + Lọc động học Kinematic (d_min)
│   ├── routing_engine.py       # Edge-Expanded Graph Router, Dijkstra có Turn Penalties
│   ├── ranking.py              # Hard Constraints Filter & Multi-Criteria Utility Ranking
│   ├── recommendation_service.py # Orchestrator điều phối toàn bộ luồng gợi ý POI & dựng lộ trình
│   ├── state_machine.py        # Quản lý trạng thái chuyến đi, Geofence, Missed Waypoint
│   ├── gps_simulator.py        # Giả lập phát luồng GPS 1Hz thực tế theo động học xe
│   ├── osm_pbf_loader.py       # Bộ nạp dữ liệu mạng lưới đường thực tế từ OpenStreetMap PBF
│   └── osm_importer.py         # Nhập dữ liệu Overpass API / OSM JSON
│
├── main.py                     # API Gateway (FastAPI REST + WebSocket) & Khởi tạo tài nguyên
├── web/index.html              # Leaflet Map Visualizer theo dõi thời gian thực
├── data/                       # Dữ liệu mạng đường mẫu (Hà Nội Cổ Linh) và file PBF Việt Nam
├── benchmark/                  # Bộ đánh giá hiệu năng (LVR, DRR, Optimality Gap, Latency)
└── tests/                      # 17 kiểm thử tự động (Unit, Invariants, API, WebSocket)
```

### Chi tiết nhiệm vụ từng Module:

| Module / File | Trách nhiệm chính | Vấn đề giải quyết |
| :--- | :--- | :--- |
| **`models/destination.py`** | Định nghĩa thực thể `Destination` | Ngăn chặn lỗi dẫn đường vào tâm bãi cỏ/tòa nhà bằng cách bắt buộc khai báo `access_coordinate` (cổng thực tế). Lưu giữ bất biến điểm đến cuối. |
| **`models/poi.py`** | Định nghĩa `POI`, `POICategory`, `DwellTimeProfile`, `OpeningHours` | Phân loại POI và gán thời gian dừng chân dự kiến: `QUICK_STOP` (10 phút - xăng/ATM), `SHORT_STAY` (15 phút - cafe), `SIT_DOWN` (30 phút - nhà hàng). Kiểm tra giờ mở cửa theo thời gian đến thực tế. |
| **`models/graph.py`** | Mô hình hóa mạng lưới đường | Đại diện cho các đoạn đường có hướng (`DirectedEdge`), dải phân cách (`is_median_divided`), số làn xe, góc hướng (`bearing_deg`) và các cấu trúc cấm rẽ / phạt rẽ (`TurnPenalty`). |
| **`models/session.py`** | Quản lý phiên hành trình `TripSession` | Cung cấp hàm `verify_destination_integrity()` để kiểm tra chặng cuối cùng của lộ trình có luôn trỏ về đúng Destination ban đầu hay không. |
| **`services/gemini_parser.py`** | NLU hiểu giọng nói/câu lệnh | Chuyển câu nói tự do của tài xế (VD: *"xe sắp cạn xăng rồi tìm cây petrolimex nào tiện đường"*) thành cấu trúc dữ liệu chuẩn (`category=FUEL`, `preferred_brands=['Petrolimex']`, `trip_context=LOW_FUEL`). |
| **`services/query_parser.py`** | Bộ phân tích cú pháp Regex dự phòng | Đảm bảo hệ thống vẫn chạy ổn định $100\%$ kể cả khi mất mạng, mất API key hoặc Gemini timeout. |
| **`services/spatial_corridor.py`** | Lọc hành lang không gian & Động học | 1) Sử dụng Uber H3 phân ô lục giác dọc theo tuyến đường gốc để loại ngay các điểm ngoài hành lang.<br>2) Áp dụng công thức $d_{\min} = v_t(t_{react}) + \frac{v_t^2}{2a}$ loại bỏ điểm quá gần không kịp phanh.<br>3) Loại bỏ điểm nằm sau lưng xe ($> 90^\circ$). |
| **`services/routing_engine.py`** | Định tuyến đồ thị mở rộng cạnh (Edge-Expanded) | Dijkstra trên đồ thị mà đỉnh là các cạnh đường. Tính thời gian chính xác của chặng 1 ($C_t \to \text{POI}$) và chặng 2 ($\text{POI} \to D$), cộng thêm độ trễ đèn đỏ, nhường đường rẽ trái và cấm quay đầu qua dải phân cách cứng. |
| **`services/ranking.py`** | Lọc điều kiện cứng & Chấm điểm tiện ích | 1) Lọc cứng: POI phải mở cửa tại thời điểm xe đến ($t + \text{duration}_{\text{leg1}}$), rating $\ge 3.5$, thời gian lệch đường không vượt quá ngưỡng chịu đựng.<br>2) Chấm điểm Utility $\mathcal{U}(p)$ theo trọng số ngữ cảnh. |
| **`services/recommendation_service.py`** | Điều phối toàn trình (Orchestrator) | Nhận yêu cầu, gọi NLU, lấy lộ trình gốc, chạy bộ lọc hành lang, gọi định tuyến tính 2 chặng, xếp hạng điểm tối ưu, dựng `NavigationPlan` và phát thông báo văn bản. |
| **`services/state_machine.py`** | Quản lý vòng đời chuyến đi & Sự cố | Theo dõi toạ độ GPS 1Hz qua Geofence: chuyển trạng thái từ đang đi $\to$ đã đến POI $\to$ tiếp tục đi $\to$ về đích. Tự động phát hiện khi tài xế đi vượt qua điểm rẽ (Missed Waypoint) để tự hủy điểm dừng và định tuyến thẳng về đích. |
| **`services/gps_simulator.py`** | Giả lập di chuyển thực tế | Phát luồng toạ độ GPS 1Hz với tốc độ tăng giảm và hướng đầu xe thực tế để kiểm thử hệ thống mà không cần xe chạy ngoài đường. |
| **`main.py`** | Giao diện cổng dịch vụ (FastAPI) | Cung cấp REST API cho app trên xe và WebSocket truyền dữ liệu GPS và nhận cảnh báo theo thời gian thực. |

---

## 3. Quy Trình Tổng Quát (End-to-End Workflow)

Dưới đây là kịch bản hoàn chỉnh của một chu kỳ chuyến đi từ lúc khởi hành cho đến khi hoàn thành:

```mermaid
sequenceDiagram
    autonumber
    actor Driver as Tài xế (In-Cabin)
    participant UI as Giao diện xe / Head Unit
    participant API as FastAPI Gateway (main.py)
    participant RecEngine as RecommendationService
    participant Parser as Gemini / QueryParser
    participant Corridor as Spatial Corridor & Kinematics
    participant Router as Edge-Expanded Router
    participant Ranker as MultiCriteriaRanker
    participant SM as TripStateMachine

    Note over Driver, UI: Giai đoạn 1: Khởi tạo chuyến đi
    Driver->>UI: Đặt điểm đến D (Destination)
    UI->>API: Khởi tạo TripSession (state: NAVIGATING_DIRECT)
    
    Note over Driver, UI: Giai đoạn 2: Phát sinh nhu cầu dọc đường
    Driver->>UI: Phát lệnh "Tìm cây xăng gần nhất tiện đường"
    UI->>API: POST /api/v1/recommend (TextQuery, Telemetry, Destination)
    
    API->>RecEngine: recommend(request)
    RecEngine->>Parser: parse(query) -> category, brands, context
    RecEngine->>Router: Tính lộ trình gốc C_t -> D (Baseline Route)
    RecEngine->>Corridor: filter_candidates(POIs, baseline_polyline, telemetry)
    Note over Corridor: 1. H3 Corridor Buffer<br/>2. Look-ahead d_min<br/>3. Bearing <= 90 deg
    
    loop Tính toán cho từng POI hợp lệ
        RecEngine->>Router: compute_two_leg_detour(C_t -> POI -> D)
        Router-->>RecEngine: Leg 1, Leg 2, Detour Time (Delta t), Detour Dist
        RecEngine->>Ranker: passes_hard_constraints (Giờ mở cửa, Rating floor, Max detour)
        RecEngine->>Ranker: score_candidate (Tính U(p) theo trọng số context)
    end
    
    RecEngine->>Ranker: rank_candidates() -> Chọn POI* có Utility cao nhất
    RecEngine->>RecEngine: Đóng gói NavigationPlan [Leg 1, Leg 2]
    Note over RecEngine: Assert Terminal Invariant:<br/>Leg 2 Target == Destination D
    RecEngine-->>API: Trả về RecommendPOIResponse (POI*, Plan, Notification)
    
    API->>SM: get_or_create_session(active_plan, waypoint=POI*)
    Note over SM: Chuyển state: NAVIGATING_LEG_1
    API-->>UI: Hiển thị lộ trình mới & Thông báo "+2 phút lệch tuyến"
    
    Note over Driver, SM: Giai đoạn 3: Di chuyển & Theo dõi Geofence 1Hz
    loop Cập nhật GPS mỗi giây (1Hz)
        UI->>API: POST /api/v1/trip/{id}/telemetry (hoặc qua WebSocket)
        API->>SM: update_telemetry(telemetry)
        alt Xe đến gần POI (Khoảng cách <= 30m & Vận tốc < 0.5 m/s)
            SM-->>API: state: AT_WAYPOINT ("Đã đến trạm xăng")
            API-->>UI: Hiển thị nút "Tiếp tục hành trình" (Resume)
        else Tài xế đi vượt qua điểm rẽ (Khoảng cách tăng dần & > 250m)
            SM->>Router: Định tuyến lại C_t -> D
            SM-->>API: state: NAVIGATING_DIRECT (Missed Waypoint Auto-Reroute)
            API-->>UI: "Đã bỏ qua trạm xăng, tự động dẫn đường về D"
        end
    end
    
    Note over Driver, SM: Giai đoạn 4: Tiếp tục đến đích
    Driver->>UI: Bấm "Resume" (hoặc xe tự rời POI > 50m)
    UI->>API: POST /api/v1/trip/{id}/resume
    API->>SM: resume_waypoint() -> state: NAVIGATING_LEG_2
    
    loop Cập nhật GPS chặng cuối
        UI->>API: Telemetry 1Hz
        SM->>SM: Kiểm tra Geofence Destination D (Khoảng cách <= 30m & V < 0.5 m/s)
    end
    SM-->>API: state: TRIP_COMPLETED ("Đã đến đích cuối cùng!")
    API-->>UI: Kết thúc hành trình an toàn
```

---

## 4. Các Nhánh Rẽ Quyết Định & Tình Huống Ngoại Lệ (Decision Trees)

Hệ thống xử lý đầy đủ các nhánh rẽ trong mọi tình huống thực tế:

```mermaid
flowchart TD
    Start([Nhận yêu cầu: TextQuery + Telemetry + Destination]) --> NLU[Gemini AI / Rule-based Parser]
    NLU --> BaseRoute[Tính lộ trình gốc C_t -> D]
    BaseRoute --> CatFilter[Lọc POI theo danh mục yêu cầu]
    
    CatFilter --> KinematicCheck{Kiểm tra Động học & Hành lang H3}
    
    KinematicCheck -- Nằm ngoài H3 Corridor --> DropKinematic[Loại bỏ: Ngoài hành lang]
    KinematicCheck -- Khoảng cách < d_min --> DropTooClose[Loại bỏ: Quá gần, không kịp phanh]
    KinematicCheck -- Góc lệch heading > 90° --> DropBehind[Loại bỏ: Nằm sau lưng xe]
    KinematicCheck -- Thỏa mãn d_min & góc chiếu --> RouteCost[Tính định tuyến 2 chặng: C_t -> POI -> D]

    RouteCost --> HardCheck{Kiểm tra Điều kiện cứng}
    HardCheck -- Đóng cửa lúc xe đến --> DropClosed[Loại bỏ: Chưa mở/Đã đóng cửa lúc ETA]
    HardCheck -- Rating < Min Floor --> DropLowRating[Loại bỏ: Đánh giá kém]
    HardCheck -- Detour > Max cho phép --> DropDetour[Loại bỏ: Lệch tuyến quá lâu]
    HardCheck -- Đạt tất cả tiêu chí --> Score[Tính điểm Utility U: Detour + Quality + Brand]

    Score --> CheckAnyCandidate{Có ít nhất 1 ứng viên đạt?}
    CheckAnyCandidate -- Không --> NoCandidate[Trả về: NO_CANDIDATE_FOUND<br/>Giữ nguyên lộ trình gốc C_t -> D]
    CheckAnyCandidate -- Có --> PickBest[Chọn POI* có Utility cao nhất]
    
    PickBest --> BuildPlan[Tạo NavigationPlan 2 Chặng]
    BuildPlan --> VerifyInvariant{Kiểm tra Terminal Invariant:<br/>Target chặng 2 == D?}
    VerifyInvariant -- Sai --> FatalError[Báo động hệ thống Invariant Violated]
    VerifyInvariant -- Đúng --> StartLeg1[Bắt đầu điều hướng: NAVIGATING_LEG_1]

    StartLeg1 --> TelemetryLoop[Nhận luồng Telemetry 1Hz]
    TelemetryLoop --> CheckGeofence{Vị trí xe hiện tại?}
    
    CheckGeofence -- Đã vào POI: R <= 30m & v < 0.5 m/s --> AtWaypoint[Chuyển state: AT_WAYPOINT]
    CheckGeofence -- Đi vượt qua điểm rẽ: dist > 250m & tăng dần --> MissedWaypoint[Kích hoạt: MISSED_WAYPOINT_HANDLER]
    CheckGeofence -- Đang di chuyển bình thường --> TelemetryLoop

    MissedWaypoint --> AutoReroute[Hủy POI, Định tuyến thẳng C_t -> D không bắt quay đầu]
    AutoReroute --> NavDirect[Chuyển state: NAVIGATING_DIRECT]
    NavDirect --> FinalDestCheck

    AtWaypoint --> WaitResume{Tài xế ấn Resume hoặc Xe rời POI > 50m?}
    WaitResume -- Đúng --> StartLeg2[Chuyển state: NAVIGATING_LEG_2]
    StartLeg2 --> FinalDestCheck{Xe đến Geofence Đích D?<br/>R <= 30m & v < 0.5 m/s}
    
    FinalDestCheck -- Chưa --> FinalDestCheck
    FinalDestCheck -- Đúng --> TripCompleted([TRIP_COMPLETED: Chuyến đi hoàn tất])
```

---

## 5. Các Công Thức & Bất Biến Toán Học Cốt Lõi

### 5.1 Giới hạn động học đón đầu ($d_{\min}$)
$$d_{\min} = v_t \cdot (t_{\text{react}} + t_{\text{maneuver}}) + \frac{v_t^2}{2 \cdot a_{\text{decel}}}$$
* $v_t$: Vận tốc tức thời của xe $(\text{m/s})$.
* $t_{\text{react}} = 2.0\text{s}$: Thời gian nhận thức và phản xạ của tài xế.
* $a_{\text{decel}} = 2.5\text{ m/s}^2$: Gia tốc giảm tốc phanh an toàn, êm ái cho hành khách.
* **Ý nghĩa:** Nếu xe đang chạy $60\text{ km/h} \approx 16.67\text{ m/s}$, thì $d_{\min} \approx 89\text{ mét}$. Mọi POI nằm cách xe dưới $89\text{m}$ sẽ bị loại ngay lập tức để tránh phanh gấp nguy hiểm.

### 5.2 Chi phí thời gian lệch tuyến ($\Delta t$)
$$\Delta t(p) = \Big[ T(\text{Leg}_1: C_t \to p_{\text{entry}}) + T(\text{Leg}_2: p_{\text{exit}} \to D) \Big] - T(C_t \to D)$$
Hệ thống sử dụng đồ thị mở rộng cạnh (Edge-Expanded Graph). Mỗi thao tác rẽ tại nút giao được cộng thêm chi phí:
$$\text{Penalty}_{\text{turn}} = T_{\text{signal}} + T_{\text{gap\_acceptance}} + C_{\text{safety}}$$
* Rẽ phải / đi thẳng: Phạt thấp ($+5\text{s}$ đến $+10\text{s}$).
* Rẽ trái cắt dòng phương tiện: Phạt cao ($+45\text{s}$ đến $+60\text{s}$).
* Quay đầu hoặc cắt qua dải phân cách cứng: Phạt cực nặng ($+90,000\text{s}$ - tương đương cấm đi).

### 5.3 Hàm xếp hạng tiện ích đa mục tiêu ($\mathcal{U}$)
$$\mathcal{U}(p) = w_{\text{detour}} \cdot S_{\text{detour}}(p) + w_{\text{quality}} \cdot S_{\text{quality}}(p) + w_{\text{brand}} \cdot S_{\text{brand}}(p)$$
* **Điểm lệch tuyến:** $S_{\text{detour}}(p) = 100 \times \max\left(0, 1 - \frac{\Delta t(p)}{T_{\max}}\right)$, với $T_{\max} \in \{600\text{s}, 900\text{s}, 1800\text{s}\}$ tùy loại dịch vụ.
* **Điểm chất lượng:** $S_{\text{quality}}(p) = \frac{\text{Rating}(p)}{5.0} \times 100$.
* **Điểm thương hiệu:** $S_{\text{brand}}(p) = 100$ nếu đúng thương hiệu yêu thích, ngược lại bằng $0$.
* **Bảng trọng số thích ứng theo ngữ cảnh:**
  | Ngữ cảnh (`TripContext`) | $w_{\text{detour}}$ | $w_{\text{quality}}$ | $w_{\text{brand}}$ | Lý do |
  | :--- | :---: | :---: | :---: | :--- |
  | `COMMUTE_RUSH_HOUR` (Giờ cao điểm / vội) | **0.80** | 0.15 | 0.05 | Ưu tiên tối đa việc ít tốn thời gian nhất |
  | `LOW_FUEL` (Sắp cạn pin / hết xăng) | **0.80** | 0.15 | 0.05 | Cần tiếp cận điểm nạp ngay lập tức |
  | `LEISURE_TRIP` / `TOURIST` (Du lịch / thư thả) | 0.30 | **0.50** | **0.20** | Chấp nhận đi xa hơn để có quán ngon, cảnh đẹp |
  | `BALANCED` (Tiêu chuẩn mặc định) | 0.50 | 0.30 | 0.20 | Cân bằng hài hòa mọi yếu tố |

---

## 6. Hướng Dẫn Đào Sâu & Các Điểm Bạn Có Thể Đặt Câu Hỏi Bất Kỳ Lúc Nào

Tài liệu này được thiết kế như một bản đồ dẫn đường cho bạn. Dưới đây là các chủ đề chuyên sâu bạn có thể chất vấn bất cứ lúc nào:

1. **Về Routing & Thuật toán Đồ thị:**
   * *Tại sao phải dùng Edge-Expanded Graph thay vì Node-based Dijkstra thông thường?*
   * *Hệ thống nhận diện dải phân cách cứng (median divider) từ thẻ OpenStreetMap như thế nào?*
   * *Làm thế nào để đo đạc và điều chỉnh trọng số phạt rẽ trái ($T_{signal}, T_{gap\_acceptance}$)?*

2. **Về Xử lý Không gian & Động học:**
   * *H3 Hexagonal Indexing hoạt động ra sao và độ phân giải resolution 8 ứng với bán kính bao nhiêu?*
   * *Khi xe tăng tốc từ $40\text{ km/h}$ lên $90\text{ km/h}$ trên cao tốc, $d_{\min}$ thay đổi như thế nào và hệ thống xử lý chuyển làn ra sao?*

3. **Về Máy trạng thái & Xử lý thời gian thực:**
   * *Thuật toán phát hiện Missed Waypoint hoạt động ra sao để không bị nhận diện nhầm khi xe đang dừng chờ đèn đỏ gần ngã rẽ?*
   * *Làm thế nào WebSocket đồng bộ trạng thái khi kết nối mạng chập chờn?*

4. **Về Trí tuệ nhân tạo NLU:**
   * *Gemini 2.5 Flash trích xuất các thuộc tính ngầm định (ví dụ: "con đói quá" $\to$ `RESTAURANT`, "hết bình" $\to$ `EV_CHARGING`) như thế nào?*
   * *Cơ chế Fallback hoạt động ra sao khi mất kết nối Internet trên xe?*

5. **Về Dữ liệu thực tế & Benchmark:**
   * *Làm thế nào để nạp dữ liệu OSM PBF của một tỉnh/thành phố khác vào hệ thống?*
   * *Chỉ số Optimality Gap vs Oracle trong benchmark runner chứng minh điều gì?*

---
*Tài liệu được sinh tự động và chuẩn hóa kỹ thuật cho hệ thống Dynamic In-Route Navigation.*
