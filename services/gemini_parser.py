from __future__ import annotations
import os
import logging
from typing import List, Optional
from pydantic import BaseModel, Field

from pathlib import Path

try:
    from dotenv import load_dotenv, find_dotenv
    _repo_root_env = Path(__file__).resolve().parent.parent / ".env"
    if _repo_root_env.exists():
        load_dotenv(dotenv_path=_repo_root_env)
    else:
        load_dotenv(find_dotenv())
except ImportError:
    pass

from models.poi import POICategory
from models.query import TextQuery, TripContext
from services.query_parser import TextQueryParser

logger = logging.getLogger(__name__)


class GeminiIntentOutput(BaseModel):
    """
    Structured Output schema for Google AI Studio Gemini API.
    """
    category: str = Field(
        ...,
        description="One of: FUEL, EV_CHARGING, CAFE, RESTAURANT, ATM, CONVENIENCE, PARKING, REST_AREA"
    )
    preferred_brands: List[str] = Field(
        default_factory=list,
        description="Brand names mentioned or implied (e.g., Petrolimex, VinFast, Highlands Coffee)"
    )
    trip_context: str = Field(
        default="balanced",
        description="One of: commute_rush_hour, low_fuel, leisure_trip, tourist, balanced"
    )
    max_acceptable_detour_min: Optional[float] = Field(
        default=None,
        description="Max detour in minutes if specified by driver, else null"
    )
    min_rating: Optional[float] = Field(
        default=3.5,
        description="Minimum star rating (1.0 - 5.0) if driver requested high quality"
    )
    urgency_reasoning: str = Field(
        default="",
        description="Brief reasoning in Vietnamese/English for the extracted intent and context"
    )


class GeminiQueryParser:
    """
    Production-grade automotive NLU parser powered by Google AI Studio Gemini API.
    Extracts structured intent, brand affinity, trip context, and detour thresholds
    from natural in-cabin voice commands in Vietnamese or English.
    
    Gracefully falls back to rule-based TextQueryParser if API keys are missing or offline.
    """

    SYSTEM_INSTRUCTION = (
        "You are an advanced automotive in-cabin assistant for in-route navigation. "
        "A driver is currently driving toward their final destination and speaks a command or request. "
        "Extract the exact POI category, preferred brands, trip context urgency, and detour tolerance. "
        "Categories must strictly map to: FUEL, EV_CHARGING, CAFE, RESTAURANT, ATM, CONVENIENCE, PARKING, REST_AREA. "
        "Contexts must strictly map to: commute_rush_hour, low_fuel, leisure_trip, tourist, balanced. "
        "If the driver mentions urgent fuel/battery ('gần hết xăng', 'cạn pin'), use context 'low_fuel'. "
        "If the driver is in a hurry ('vội', 'gấp', 'nhanh'), use context 'commute_rush_hour'."
    )

    DEFAULT_MODEL = "gemini-3.5-flash-lite"

    def __init__(self, api_key: Optional[str] = None, model_name: Optional[str] = None):
        self.api_key = api_key if api_key is not None else (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"))
        env_model = os.environ.get("GEMINI_MODEL") or os.environ.get("GOOGLE_MODEL")
        if model_name is not None and model_name.strip():
            self.model_name = model_name.strip()
        elif env_model and env_model.strip():
            self.model_name = env_model.strip()
        else:
            self.model_name = self.DEFAULT_MODEL
        self._client = None

        if self.api_key:
            try:
                from google import genai
                from google.genai import types
                self._client = genai.Client(
                    api_key=self.api_key,
                    http_options=types.HttpOptions(
                        timeout=10000,
                        retry_options=types.HttpRetryOptions(attempts=1)
                    )
                )
                logger.info(f"GeminiQueryParser initialized with model '{self.model_name}' and Google AI Studio API key.")
            except Exception as e:
                logger.warning(f"Failed to initialize google-genai client: {e}. Falling back to rule-based parser.")

    @property
    def is_ai_enabled(self) -> bool:
        return self._client is not None

    def parse(self, raw_query: TextQuery) -> TextQuery:
        """
        Parses the driver's natural language query using Gemini if available,
        otherwise falls back to TextQueryParser.
        """
        if not self.is_ai_enabled:
            return TextQueryParser.parse(raw_query)

        try:
            from google.genai import types

            prompt = (
                f"Driver query: \"{raw_query.text}\"\n"
                f"Current category (if already specified): {raw_query.category.value if raw_query.category else 'None'}\n"
                f"Current context: {raw_query.trip_context.value}"
            )

            response = self._client.models.generate_content(
                model=self.model_name,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=self.SYSTEM_INSTRUCTION,
                    response_mime_type="application/json",
                    response_schema=GeminiIntentOutput,
                    temperature=0.1,
                ),
            )

            # Parse structured output from response
            structured_data = GeminiIntentOutput.model_validate_json(response.text)

            # Map category
            cat_map = {
                "FUEL": POICategory.FUEL,
                "EV_CHARGING": POICategory.EV_CHARGING,
                "CAFE": POICategory.CAFE,
                "RESTAURANT": POICategory.RESTAURANT,
                "ATM": POICategory.ATM,
                "CONVENIENCE": POICategory.CONVENIENCE,
                "PARKING": POICategory.PARKING,
                "REST_AREA": POICategory.REST_AREA,
            }
            category = cat_map.get(structured_data.category.upper(), raw_query.category or POICategory.FUEL)

            # Map context
            ctx_map = {
                "commute_rush_hour": TripContext.COMMUTE_RUSH_HOUR,
                "low_fuel": TripContext.LOW_FUEL,
                "leisure_trip": TripContext.LEISURE_TRIP,
                "tourist": TripContext.TOURIST,
                "balanced": TripContext.BALANCED,
            }
            context = ctx_map.get(structured_data.trip_context.lower(), raw_query.trip_context)

            # Detour seconds
            detour_sec = raw_query.max_acceptable_detour_sec
            if structured_data.max_acceptable_detour_min is not None:
                detour_sec = structured_data.max_acceptable_detour_min * 60.0

            # Merge brands
            brands = list(set(raw_query.preferred_brands + structured_data.preferred_brands))

            # Rating
            min_rating = structured_data.min_rating if structured_data.min_rating is not None else raw_query.min_rating

            return TextQuery(
                text=raw_query.text,
                category=category,
                preferred_brands=brands,
                max_acceptable_detour_sec=detour_sec,
                trip_context=context,
                min_rating=min_rating,
            )
        except Exception as e:
            logger.warning(f"Gemini API call failed ({e}); falling back to deterministic parser.")
            return TextQueryParser.parse(raw_query)
