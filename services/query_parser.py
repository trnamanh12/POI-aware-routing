from __future__ import annotations
import re
from typing import List, Optional, Tuple
from models.poi import POICategory, DwellTimeProfile
from models.query import TextQuery, TripContext


class TextQueryParser:
    """
    Parses unstructured natural language text queries into structured criteria
    including POI category, preferred brands, rating expectations, detour tolerance,
    and trip context. Supports Vietnamese and English.
    """

    CATEGORY_PATTERNS = {
        POICategory.FUEL: [
            r"xăng", r"cây xăng", r"trạm xăng", r"petrol", r"gas station", r"fuel", r"refuel", r"đổ xăng"
        ],
        POICategory.EV_CHARGING: [
            r"sạc điện", r"trạm sạc", r"sạc pin", r"ev", r"charging", r"charge", r"vinfast charging"
        ],
        POICategory.CAFE: [
            r"cà phê", r"cafe", r"coffee", r"highlands", r"starbucks", r"trà sữa", r"tea"
        ],
        POICategory.RESTAURANT: [
            r"quán ăn", r"nhà hàng", r"ăn trưa", r"ăn tối", r"cơm", r"phở", r"bún", r"restaurant", r"food", r"dining"
        ],
        POICategory.ATM: [
            r"atm", r"rút tiền", r"cây atm", r"ngân hàng", r"cash machine"
        ],
        POICategory.CONVENIENCE: [
            r"tiện lợi", r"tạp hóa", r"circle k", r"winmart", r"7-eleven", r"convenience", r"grocery"
        ],
        POICategory.PARKING: [
            r"bãi đỗ", r"bãi xe", r"gửi xe", r"parking", r"garage"
        ],
        POICategory.REST_AREA: [
            r"trạm dừng", r"trạm nghỉ", r"rest area", r"rest stop"
        ],
    }

    KNOWN_BRANDS = [
        "Petrolimex", "PVOIL", "Mipec", "Military Petroleum",
        "VinFast", "EVN",
        "Highlands", "Starbucks", "The Coffee House", "Phuc Long", "Trung Nguyen",
        "Circle K", "WinMart", "FamilyMart", "7-Eleven",
        "Vietcombank", "Techcombank", "BIDV", "VietinBank", "MB Bank", "VPBank"
    ]

    RUSH_HOUR_KEYWORDS = [
        r"tiện đường", r"nhanh nhất", r"gấp", r"rush", r"quick", r"vội", r"đang vội", r"ít lệch đường"
    ]
    LEISURE_KEYWORDS = [
        r"ngon", r"view đẹp", r"chất lượng", r"sang trọng", r"leisure", r"relax", r"nghỉ ngơi", r"best rated"
    ]

    @classmethod
    def parse(cls, raw_query: TextQuery) -> TextQuery:
        """
        Enriches or completes a TextQuery instance using rule-based natural language parsing.
        """
        text = raw_query.text.lower()

        # Inferred Category
        inferred_category = raw_query.category
        if not inferred_category:
            for cat, patterns in cls.CATEGORY_PATTERNS.items():
                if any(re.search(pat, text, re.IGNORECASE) for pat in patterns):
                    inferred_category = cat
                    break

        # Brand Detection
        detected_brands = list(raw_query.preferred_brands)
        for brand in cls.KNOWN_BRANDS:
            if re.search(r"\b" + re.escape(brand.lower()) + r"\b", text, re.IGNORECASE):
                if brand not in detected_brands:
                    detected_brands.append(brand)

        # Context Inferences
        inferred_context = raw_query.trip_context
        if inferred_context == TripContext.BALANCED:
            if any(re.search(pat, text, re.IGNORECASE) for pat in cls.RUSH_HOUR_KEYWORDS):
                inferred_context = TripContext.COMMUTE_RUSH_HOUR
            elif any(re.search(pat, text, re.IGNORECASE) for pat in cls.LEISURE_KEYWORDS):
                inferred_context = TripContext.LEISURE_TRIP

        # Detour Tolerance Inferences
        max_detour = raw_query.max_acceptable_detour_sec
        # If user explicitly specified minutes e.g. "dưới 5 phút" or "< 10 min"
        minute_match = re.search(r"(\d+)\s*(?:phút|min|m)", text)
        if minute_match:
            max_detour = float(minute_match.group(1)) * 60.0

        return TextQuery(
            text=raw_query.text,
            category=inferred_category or POICategory.FUEL,
            preferred_brands=detected_brands,
            max_acceptable_detour_sec=max_detour,
            trip_context=inferred_context,
            min_rating=raw_query.min_rating,
        )
