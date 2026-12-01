"""ERIQ advanced assessment and analytics helpers.

These functions are deterministic decision-support calculations. They are not
a substitute for field verification or professional emergency command.
"""
from datetime import datetime, timezone
from statistics import mean


def calculate_impact_score(
    hazard_intensity: float,
    building_damage_pct: float,
    vulnerability_index: float,
    accessibility_score: float,
    affected_population: int,
) -> dict:
    """Return a transparent 0-100 impact score and severity band."""
    hazard = max(0.0, min(100.0, float(hazard_intensity)))
    damage = max(0.0, min(100.0, float(building_damage_pct)))
    vulnerability = max(0.0, min(1.0, float(vulnerability_index)))
    access = max(0.0, min(1.0, float(accessibility_score)))
    population_factor = min(100.0, max(0, int(affected_population)) / 1000.0)

    components = {
        "hazard": hazard * 0.30,
        "building_damage": damage * 0.25,
        "vulnerability": vulnerability * 100.0 * 0.20,
        "accessibility_risk": (1.0 - access) * 100.0 * 0.15,
        "population_exposure": population_factor * 0.10,
    }
    score = round(sum(components.values()), 1)
    severity = "Critical" if score >= 75 else "High" if score >= 55 else "Moderate" if score >= 30 else "Low"
    return {
        "impact_score": score,
        "severity": severity,
        "components": {key: round(value, 1) for key, value in components.items()},
        "method": "Weighted decision-support score (0-100); verify with field observations.",
        "assessed_at": datetime.now(timezone.utc).isoformat(),
    }


def estimate_resource_demand(population: int, severity_score: float, vulnerability_index: float, accessibility_score: float) -> dict:
    """Rule-based fallback estimate, used when no trained model is available."""
    population = max(0, int(population))
    severity = max(0.0, min(100.0, float(severity_score))) / 100.0
    vulnerability = max(0.0, min(1.0, float(vulnerability_index)))
    access_risk = 1.0 - max(0.0, min(1.0, float(accessibility_score)))
    multiplier = 0.75 + severity * 0.65 + vulnerability * 0.35 + access_risk * 0.25
    people = population * multiplier
    return {
        "food_packets": int(round(people * 2.0)),
        "water_litres": int(round(people * 3.0)),
        "medical_kits": max(1, int(round(people / 50.0))) if population else 0,
        "shelter_capacity": int(round(people * 0.35)),
        "method": "Transparent rule-based estimate; replace with locally validated model outputs when available.",
        "assumptions": [
            "2 food packets per adjusted person",
            "3 litres of water per adjusted person",
            "1 medical kit per 50 adjusted people",
            "Shelter planning for 35% of adjusted population",
        ],
    }


def report_reliability_score(report: dict, previous_reports: list[dict] | None = None) -> float:
    """Score completeness only; never determines whether a report is true."""
    previous_reports = previous_reports or []
    score = 0.0
    if str(report.get("zone", "")).strip():
        score += 25
    if len(str(report.get("notes", "")).strip()) >= 30:
        score += 35
    if report.get("created_at"):
        score += 20
    if previous_reports:
        score += 20
    else:
        score += 10
    return round(min(100.0, score), 1)


def summarize_reports(reports: list[dict]) -> dict:
    scores = [report_reliability_score(row) for row in reports]
    return {
        "total_reports": len(reports),
        "average_completeness_score": round(mean(scores), 1) if scores else 0,
        "reports": [
            {**row, "completeness_score": report_reliability_score(row)}
            for row in reports
        ],
        "note": "Completeness is not truth verification. Reports require human review.",
    }



def compare_resource_stock(prediction: dict, resources: list[dict]) -> dict:
    """Compare estimated needs with recorded inventory; never reserves stock."""
    aliases = {
        "food_packets": ("food packets", "food packet", "food"),
        "water_litres": ("water litres", "water liters", "water"),
        "medical_kits": ("medical kits", "medical kit", "medical"),
    }
    stock = {}
    for row in resources:
        name = str(row.get("item", "")).strip().lower()
        stock[name] = stock.get(name, 0) + max(0, int(row.get("quantity", 0) or 0))
    result = {}
    for key, terms in aliases.items():
        available = sum(qty for name, qty in stock.items() if any(term in name for term in terms))
        required = max(0, int(prediction.get(key, 0) or 0))
        result[key] = {
            "required": required,
            "available": available,
            "gap": max(0, required - available),
            "status": "Sufficient" if available >= required else "Shortfall",
        }
    return result
