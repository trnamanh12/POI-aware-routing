import pytest
from data.sample_hanoi_network import create_hanoi_network
from services.recommendation_service import RecommendationService
from services.state_machine import TripStateMachine


@pytest.fixture
def hanoi_network():
    router, pois, dest = create_hanoi_network()
    return router, pois, dest


@pytest.fixture
def recommendation_service(hanoi_network):
    router, pois, dest = hanoi_network
    return RecommendationService(router=router, poi_database=pois)


@pytest.fixture
def state_machine(hanoi_network):
    router, pois, dest = hanoi_network
    return TripStateMachine(router=router)
