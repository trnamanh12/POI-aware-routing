from unittest.mock import MagicMock, patch
import pytest
from models.poi import POICategory
from models.query import TextQuery, TripContext
from services.gemini_parser import GeminiQueryParser, GeminiIntentOutput


def test_gemini_parser_fallback_without_api_key():
    """
    When GEMINI_API_KEY is not set, parser should cleanly fallback to TextQueryParser.
    """
    with patch.dict("os.environ", {"GEMINI_API_KEY": "", "GOOGLE_API_KEY": ""}):
        parser = GeminiQueryParser(api_key=None)
        assert not parser.is_ai_enabled

        query = TextQuery(text="Tìm trạm xăng Petrolimex gần nhất")
        result = parser.parse(query)

        assert result.category == POICategory.FUEL
        assert "Petrolimex" in result.preferred_brands
        assert result.trip_context == TripContext.COMMUTE_RUSH_HOUR or result.trip_context == TripContext.BALANCED


def test_gemini_parser_with_mocked_gemini_response():
    """
    Verify that when Gemini API is active, structured JSON output is mapped to TextQuery correctly.
    """
    parser = GeminiQueryParser(api_key="mock-test-key")
    assert parser.is_ai_enabled

    mock_json_response = (
        '{"category": "GAS_STATION", "preferred_brands": ["Petrolimex"], '
        '"trip_context": "low_fuel", "max_acceptable_detour_min": 7.5, '
        '"min_rating": 4.0, "urgency_reasoning": "Driver is nearly out of fuel"}'
    )

    mock_client = MagicMock()
    mock_response = MagicMock()
    mock_response.text = (
        '{"category": "FUEL", "preferred_brands": ["Petrolimex"], '
        '"trip_context": "low_fuel", "max_acceptable_detour_min": 7.5, '
        '"min_rating": 4.0, "urgency_reasoning": "Driver is nearly out of fuel"}'
    )
    mock_client.models.generate_content.return_value = mock_response
    parser._client = mock_client

    raw_query = TextQuery(text="Xe gần cạn bình xăng rồi, tìm trạm Petrolimex gấp trong vòng 7 phút")
    result = parser.parse(raw_query)

    assert result.category == POICategory.FUEL
    assert "Petrolimex" in result.preferred_brands
    assert result.trip_context == TripContext.LOW_FUEL
    assert result.max_acceptable_detour_sec == 450.0  # 7.5 min * 60
    assert result.min_rating == 4.0
    mock_client.models.generate_content.assert_called_once()
    assert mock_client.models.generate_content.call_args.kwargs["model"] == parser.model_name


def test_gemini_parser_model_configuration():
    """
    Verify model configuration precedence:
    1. Explicit constructor argument
    2. GEMINI_MODEL env var
    3. GOOGLE_MODEL env var
    4. Default model ('gemini-3.5-flash-lite')
    """
    # 1. Default model when no env vars are present
    with patch.dict("os.environ", {"GEMINI_MODEL": "", "GOOGLE_MODEL": ""}, clear=False):
        parser = GeminiQueryParser(api_key="mock-key")
        assert parser.model_name == "gemini-3.5-flash-lite"

    # 2. GEMINI_MODEL env var
    with patch.dict("os.environ", {"GEMINI_MODEL": "gemini-2.5-pro", "GOOGLE_MODEL": ""}, clear=False):
        parser = GeminiQueryParser(api_key="mock-key")
        assert parser.model_name == "gemini-2.5-pro"

    # 3. GOOGLE_MODEL env var as fallback
    with patch.dict("os.environ", {"GEMINI_MODEL": "", "GOOGLE_MODEL": "gemini-1.5-flash"}, clear=False):
        parser = GeminiQueryParser(api_key="mock-key")
        assert parser.model_name == "gemini-1.5-flash"

    # 4. Explicit parameter overrides env var
    with patch.dict("os.environ", {"GEMINI_MODEL": "gemini-2.5-pro"}, clear=False):
        parser = GeminiQueryParser(api_key="mock-key", model_name="gemini-custom-model")
        assert parser.model_name == "gemini-custom-model"
