#!/usr/bin/env python3
"""
Interactive Real-World In-Cabin Navigation & POI Recommendation Console.
Powered by:
- Real Vietnam OpenStreetMap Road Network & POIs (vietnam-261108.osm.pbf)
- Google AI Studio (Gemini) Natural Language Understanding (.env)
"""
import os
import sys
import time
import networkx as nx

# Ensure project root is in python path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

from services.osm_pbf_loader import OSMPBFLoader
from services.gemini_parser import GeminiQueryParser
from services.recommendation_service import RecommendationService
from models.query import TextQuery, RecommendPOIRequest
from models.telemetry import VehicleTelemetry, Coordinate
from models.destination import Destination


def main():
    print("=" * 76)
    print("🚘 HỆ THỐNG ĐIỀU HƯỚNG & GỢI Ý ĐIỂM DỪNG THỜI GIAN THỰC (REAL OSM + GEMINI AI)")
    print("=" * 76)

    # 1. Check AI Engine Status
    api_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    model_name = os.environ.get("GEMINI_MODEL") or GeminiQueryParser.DEFAULT_MODEL
    if api_key:
        masked_key = api_key[:6] + "..." + api_key[-4:] if len(api_key) > 10 else "***"
        print(f"🤖 AI Studio Engine: KÍCH HOẠT ({model_name} | Key: {masked_key})")
    else:
        print("💡 AI Studio Engine: CHẾ ĐỘ NỘI BỘ (Fallback Rule-based Parser)")
        print("   -> Bạn có thể điền GEMINI_API_KEY vào file .env để kích hoạt AI Studio thật bất cứ lúc nào.")

    # 2. Load Real OSM Road Network
    print("\n📦 Đang nạp dữ liệu bản đồ OpenStreetMap Việt Nam (Cổ Linh - Gia Lâm - Ocean Park)...")
    t0 = time.perf_counter()
    router, pois, _ = OSMPBFLoader.load_corridor()
    router.build_expanded_graph()
    t1 = time.perf_counter()

    print(f"✅ Đã nạp thành công mạng lưới giao thông thật:")
    print(f"   - Số nút giao thông (Nodes): {len(router.nodes):,} nút")
    print(f"   - Số đoạn đường xe chạy (Directed Edges): {len(router.edges):,} đoạn")
    print(f"   - Số trạm dừng thật (Real POIs): {len(pois)} điểm (Petrolimex, Agribank, BIDV, VinFast, Cafe...)")
    print(f"   - Thời gian khởi động đồ thị: {(t1 - t0)*1000:.1f} ms")

    # 3. Establish Connected Corridor (Cổ Linh / Long Biên -> Vinhomes Ocean Park 1)
    largest_scc = max(nx.strongly_connected_components(router.expanded_graph), key=len)

    west_edges = [
        e_id for e_id in largest_scc
        if 105.88 <= router.nodes[router.edges[e_id].from_node].coordinate.longitude <= 105.90
        and 21.01 <= router.nodes[router.edges[e_id].from_node].coordinate.latitude <= 21.03
    ]
    east_edges = [
        e_id for e_id in largest_scc
        if router.nodes[router.edges[e_id].to_node].coordinate.longitude >= 105.935
    ]

    start_edge = router.edges[west_edges[0]]
    start_node = router.nodes[start_edge.from_node]
    dest_edge = router.edges[east_edges[0]]
    dest_coord = router.nodes[dest_edge.to_node].coordinate

    destination = Destination(
        place_id="DEST_OCEANPARK_MAIN",
        name="Đại đô thị Vinhomes Ocean Park 1",
        access_coordinate=dest_coord,
        access_node_id=dest_edge.to_node
    )

    telemetry = VehicleTelemetry(
        latitude=start_node.coordinate.latitude,
        longitude=start_node.coordinate.longitude,
        speed_mps=13.89,  # 50 km/h
        heading_deg=start_edge.bearing_deg,
    )

    print(f"\n🛣️  HÀNH TRÌNH ĐANG CHẠY: Cổ Linh (Long Biên) -> {destination.name}")
    print(f"   - Vị trí xe hiện tại: ({telemetry.latitude:.4f}, {telemetry.longitude:.4f}) | Vận tốc: {telemetry.speed_mps * 3.6:.0f} km/h")

    # 4. Setup Recommendation Service
    gemini_parser = GeminiQueryParser(api_key=api_key)
    recommender = RecommendationService(
        router=router,
        poi_database=pois,
        h3_resolution=8,
        k_rings=3,
        query_parser=gemini_parser
    )

    # 5. Realistic In-Route Test Scenarios
    test_queries = [
        "Xe sắp hết xăng rồi, tìm trạm Petrolimex tiện đường nhất",
        "Cần rút tiền gấp, tìm cây ATM ngân hàng BIDV hoặc Agribank",
        "Tìm quán cà phê gần đây để nghỉ ngơi"
    ]

    print("\n" + "-" * 76)
    print("🧪 KIỂM THỬ CÁC TÌNH HUỐNG THỰC TẾ CỦA TÀI XẾ ĐANG LÁI XE:")
    print("-" * 76)

    for idx, query_text in enumerate(test_queries, 1):
        print(f"\n[Tình huống {idx}] 🗣️  Tài xế nói: \"{query_text}\"")

        req = RecommendPOIRequest(
            trip_id=f"TRIP_REAL_{idx:03d}",
            vehicle_telemetry=telemetry,
            destination=destination,
            query=TextQuery(text=query_text, max_acceptable_detour_sec=1800)
        )

        t_start = time.perf_counter()
        response = recommender.recommend(req)
        t_calc = (time.perf_counter() - t_start) * 1000.0

        if response.selected_poi:
            poi = response.selected_poi
            print(f"   🎯 Gợi ý tối ưu: {poi.name}")
            print(f"      - Đánh giá: {poi.rating}⭐")
            print(f"      - Thời gian lệch đường (Detour): {poi.detour_seconds/60:.2f} phút ({poi.detour_seconds:.1f}s)")
            print(f"      - Điểm tiện ích tổng hợp: {poi.utility_score:.1f}/100")
            print(f"      - Lộ trình: 2 chặng (Xe -> Trạm dừng -> {destination.name})")
            print(f"      - Thời gian tính toán: {t_calc:.1f} ms")
        else:
            print(f"   ⚠️  Không tìm thấy điểm phù hợp trong hành lang an toàn.")

    print("\n" + "=" * 76)
    print("✨ HỆ THỐNG SẴN SÀNG HOẠT ĐỘNG! BẠN CÓ THỂ CHẠY LẠI BẤT KỲ LÚC NÀO:")
    print("   /home284/284-home/miniconda3/envs/vin/bin/python scripts/demo_real_system.py")
    print("=" * 76)


if __name__ == "__main__":
    main()
