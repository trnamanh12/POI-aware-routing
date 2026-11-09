#!/usr/bin/env python3
"""
Real-time In-Route POI Recommendation & Trip Simulation.
Simulates a vehicle driving from Hanoi Cổ Linh to VinUniversity Ocean Park,
issuing an in-route voice command for fuel, dynamically rerouting, and arriving at destination.
"""
import os
import sys
import time

# Ensure project root is in python path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from data.sample_hanoi_network import create_hanoi_network
from models.query import TextQuery, RecommendPOIRequest
from models.session import TripState
from services.gps_simulator import GPSTelemetrySimulator
from services.recommendation_service import RecommendationService
from services.state_machine import TripStateMachine


def run_simulation():
    print("=" * 72)
    print("🚀 BẮT ĐẦU MÔ PHỎNG CHUYẾN ĐI THỰC TẾ: HÀ NỘI -> VINUNIVERSITY OCEAN PARK")
    print("=" * 72)

    router, pois, destination = create_hanoi_network()
    recommender = RecommendationService(router=router, poi_database=pois)
    sm = TripStateMachine(router=router)

    # 1. Initialize Baseline Trip Session
    first_edge_id = "E_START_CL1"
    base_edges, base_time, base_dist = router.shortest_path_expanded(first_edge_id, destination.access_node_id)
    session = sm.get_or_create_session(
        trip_id="TRIP_HANOI_REAL_001",
        destination=destination,
    )

    print(f"📍 Điểm đến: {destination.name}")
    print(f"🛣️  Lộ trình ban đầu: {len(base_edges)} đoạn đường | Khoảng cách: {base_dist/1000:.2f} km | Thời gian: {base_time/60:.1f} phút")
    print(f"🚦 Trạng thái chuyến đi: {session.state.value.upper()}\n")

    # 2. Simulate driving along Leg 1
    simulator = GPSTelemetrySimulator(
        router=router,
        edge_path=base_edges[:2],
        start_speed_mps=10.0,
        target_cruise_speed_mps=16.67,  # 60 km/h
    )

    telemetry_stream = simulator.generate_1hz_telemetry()
    step = 0
    recommended_applied = False
    chosen_poi = None

    for telemetry in telemetry_stream:
        step += 1
        speed_kmh = telemetry.speed_mps * 3.6
        print(f"[t={step:02d}s] GPS: ({telemetry.latitude:.5f}, {telemetry.longitude:.5f}) | Vận tốc: {speed_kmh:.1f} km/h | Hướng: {telemetry.heading_deg:.1f}°")

        # Driver triggers voice command at second 5
        if step == 5 and not recommended_applied:
            voice_prompt = "Xe sắp hết xăng rồi, tìm trạm xăng Petrolimex tiện đường nhất"
            print(f"\n🗣️  TÀI XẾ NÓI: \"{voice_prompt}\"")
            print("🤖 Hệ thống AI phân tích câu lệnh và quét hành lang không gian...")

            req = RecommendPOIRequest(
                trip_id=session.trip_id,
                vehicle_telemetry=telemetry,
                destination=destination,
                query=TextQuery(text=voice_prompt)
            )

            rec_response = recommender.recommend(req)
            if rec_response.selected_poi:
                chosen_poi = rec_response.selected_poi
                print(f"✅ GỢI Ý ĐIỂM DỪNG: {chosen_poi.name}")
                print(f"   - Đánh giá: {chosen_poi.rating}⭐")
                print(f"   - Thời gian lệch đường (detour): {chosen_poi.detour_seconds/60:.2f} phút")
                print(f"   - Điểm đánh giá tiện ích: {chosen_poi.utility_score:.1f}/100\n")

                # Insert waypoint into Trip Session
                target_poi_obj = next((p for p in pois if p.place_id == chosen_poi.place_id), None)
                session.active_waypoint = target_poi_obj
                session.state = TripState.NAVIGATING_LEG_1
                session.active_plan = rec_response.navigation_plan
                session.min_distance_to_waypoint = 999999.0
                recommended_applied = True

                leg1 = rec_response.navigation_plan.legs[0]
                leg2 = rec_response.navigation_plan.legs[1]
                print(f"🔄 ĐÃ CẬP NHẬT LỘ TRÌNH 2 CHẶNG:")
                print(f"   - Chặng 1: Vị trí hiện tại -> {chosen_poi.name} ({leg1.duration_sec/60:.1f} min)")
                print(f"   - Chặng 2: {chosen_poi.name} -> {destination.name} ({leg2.duration_sec/60:.1f} min)")
                print(f"   - Trạng thái: {session.state.value.upper()}\n")

        # Update telemetry in state machine
        state, notif = sm.update_telemetry(session.trip_id, telemetry)
        if notif:
            print(f"📢 THÔNG BÁO XE: {notif}")

        if step >= 10:
            break

    # 3. Simulate Arriving at POI Waypoint
    print("\n🏁 Xe giảm tốc và rẽ vào trạm xăng Petrolimex...")
    at_poi_telemetry = telemetry.model_copy(update={
        "latitude": target_poi_obj.access_entry.latitude,
        "longitude": target_poi_obj.access_entry.longitude,
        "speed_mps": 0.0
    })
    state, notif = sm.update_telemetry(session.trip_id, at_poi_telemetry)
    print(f"⛽ Đã tới trạm dừng! Trạng thái: {state.value.upper()}")
    if notif:
        print(f"📢 Thông báo: {notif}")
    print("⏳ Đang đổ xăng (5 phút)...")

    # 4. Resume Trip to Final Destination
    print("\n🟢 Đổ xăng hoàn tất! Tài xế nhấn 'Resume' tiếp tục về đích...")
    state, notif = sm.resume_waypoint(session.trip_id)
    print(f"🚦 Trạng thái mới: {state.value.upper()} | {notif}")

    # 5. Simulate Arriving at Final Destination
    print("\n🏁 Xe chạy tới cổng chính VinUniversity Ocean Park...")
    at_dest_telemetry = telemetry.model_copy(update={
        "latitude": destination.access_coordinate.latitude,
        "longitude": destination.access_coordinate.longitude,
        "speed_mps": 0.0
    })
    state, notif = sm.update_telemetry(session.trip_id, at_dest_telemetry)
    print(f"🎉 HOÀN THÀNH CHUYẾN ĐI! Trạng thái: {state.value.upper()}")
    if notif:
        print(f"📢 {notif}")
    print("=" * 72)


if __name__ == "__main__":
    run_simulation()
