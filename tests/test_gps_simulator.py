import pytest
from data.sample_hanoi_network import create_hanoi_network
from services.gps_simulator import GPSTelemetrySimulator


def test_gps_telemetry_simulator_kinematics():
    router, pois, dest = create_hanoi_network()
    edges = ["E_START_CL1", "E_CL1_CL2"]

    sim = GPSTelemetrySimulator(
        router=router,
        edge_path=edges,
        start_speed_mps=0.0,
        target_cruise_speed_mps=15.0,  # 54 km/h
        acceleration_mps2=2.0
    )

    telemetries = []
    stream = sim.generate_1hz_telemetry()
    for _ in range(10):
        telemetries.append(next(stream))

    # Verify 10 seconds of 1Hz telemetry
    assert len(telemetries) == 10

    # Verify acceleration from 0 up to cruise speed
    assert telemetries[0].speed_mps > 0.0
    assert telemetries[5].speed_mps >= telemetries[0].speed_mps
    assert telemetries[9].speed_mps <= 15.0

    # Verify coordinates progress along corridor
    assert telemetries[9].longitude > telemetries[0].longitude
    assert telemetries[0].heading_deg == 80.0
