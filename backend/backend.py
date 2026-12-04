from datetime import datetime, timezone
from pathlib import Path
import sqlite3
import xml.etree.ElementTree as ET

import httpx  # type: ignore[import-not-found]
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware  # type: ignore[import-not-found]
from pydantic import BaseModel, Field  # type: ignore[import-not-found]

BASE_DIR = Path(__file__).resolve().parent
DATABASE_PATH = BASE_DIR / "inventory.db"

app = FastAPI(
    title="Emergency Response Intelligence API",
    description="Milestone 1 API for disaster feed ingestion, impact zones and resource inventory.",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_connection():
    connection = sqlite3.connect(DATABASE_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def initialize_database():
    with get_connection() as connection:
        connection.execute("""
            CREATE TABLE IF NOT EXISTS inventory (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                quantity INTEGER NOT NULL CHECK(quantity >= 0),
                unit TEXT NOT NULL,
                location TEXT DEFAULT ''
            )
        """)
        count = connection.execute("SELECT COUNT(*) FROM inventory").fetchone()[0]
        if count == 0:
            sample_items = [
                ("Food packets", 500, "packets", "Central relief depot"),
                ("Drinking water", 1000, "litres", "Central relief depot"),
                ("Medical kits", 120, "kits", "City medical store"),
                ("Rescue vehicles", 12, "vehicles", "Emergency base")
            ]
            connection.executemany(
                "INSERT INTO inventory (name, quantity, unit, location) VALUES (?, ?, ?, ?)",
                sample_items
            )


initialize_database()


class ResourceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    quantity: int = Field(ge=0)
    unit: str = Field(min_length=1, max_length=30)
    location: str = Field(default="", max_length=100)


class ResourceUpdate(BaseModel):
    quantity: int = Field(ge=0)


def classify_earthquake(magnitude):
    if magnitude is None:
        return "Low", 20
    score = max(0, min(100, int((float(magnitude) / 8.0) * 100)))
    if magnitude >= 6:
        return "High", score
    if magnitude >= 4:
        return "Moderate", score
    return "Low", score


def classify_gdacs(alert_level):
    alert = (alert_level or "").lower()
    if "red" in alert:
        return "High", 90
    if "orange" in alert:
        return "Moderate", 60
    return "Low", 30


async def fetch_usgs(client):
    url = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson"
    response = await client.get(url)
    response.raise_for_status()
    payload = response.json()
    events = []
    for feature in payload.get("features", []):
        properties = feature.get("properties", {})
        coordinates = (feature.get("geometry") or {}).get("coordinates") or []
        if len(coordinates) < 2:
            continue
        magnitude = properties.get("mag")
        severity, score = classify_earthquake(magnitude)
        event_time = properties.get("time")
        readable_time = datetime.fromtimestamp(event_time / 1000, timezone.utc).strftime("%Y-%m-%d %H:%M UTC") if event_time else "Unknown"
        events.append({
            "id": feature.get("id"),
            "title": properties.get("place") or "Earthquake",
            "source": "USGS",
            "latitude": float(coordinates[1]),
            "longitude": float(coordinates[0]),
            "magnitude": magnitude,
            "severity": severity,
            "score": score,
            "event_time": readable_time,
            "url": properties.get("url")
        })
    return events


def find_text(element, wanted_name):
    for child in element.iter():
        if child.tag.split("}")[-1].lower() == wanted_name.lower():
            return (child.text or "").strip()
    return ""


async def fetch_gdacs(client):
    url = "https://www.gdacs.org/xml/rss.xml"
    response = await client.get(url)
    response.raise_for_status()
    root = ET.fromstring(response.content)
    events = []
    for item in root.iter():
        if item.tag.split("}")[-1].lower() != "item":
            continue
        title = find_text(item, "title") or "GDACS disaster event"
        description = find_text(item, "description")
        point = find_text(item, "point")
        latitude = longitude = None
        if point:
            parts = point.replace(",", " ").split()
            if len(parts) >= 2:
                try:
                    latitude, longitude = float(parts[0]), float(parts[1])
                except ValueError:
                    pass
        if latitude is None or longitude is None:
            continue
        alert = find_text(item, "alertlevel") or find_text(item, "alert")
        severity, score = classify_gdacs(alert + " " + description)
        events.append({
            "id": find_text(item, "guid") or title,
            "title": title,
            "source": "GDACS",
            "latitude": latitude,
            "longitude": longitude,
            "magnitude": None,
            "severity": severity,
            "score": score,
            "event_time": find_text(item, "pubDate") or "Time unavailable",
            "url": find_text(item, "link")
        })
    return events


@app.get("/")
def root():
    return {"message": "Emergency Response Intelligence API is running", "docs": "/docs"}


@app.get("/api/health")
def health():
    return {"status": "ok", "database": "SQLite"}


@app.get("/api/disasters")
async def get_disasters():
    events = []
    feed_results = []
    timeout = httpx.Timeout(12.0, connect=8.0)
    async with httpx.AsyncClient(timeout=timeout, follow_redirects=True,
                                 headers={"User-Agent": "EmergencyResponseStudentProject/1.0"}) as client:
        for source_name, fetch_function in [("USGS", fetch_usgs), ("GDACS", fetch_gdacs)]:
            try:
                source_events = await fetch_function(client)
                events.extend(source_events)
                feed_results.append(f"{source_name}: OK ({len(source_events)})")
            except Exception as error:
                feed_results.append(f"{source_name}: unavailable")
                print(f"{source_name} feed error: {error}")

    unique_events = []
    seen = set()
    for event in events:
        key = (event["source"], str(event["id"]))
        if key not in seen:
            seen.add(key)
            unique_events.append(event)

    unique_events.sort(key=lambda event: event["score"], reverse=True)
    zones = []
    for index, event in enumerate(unique_events):
        zones.append({
            "id": f"zone-{index + 1}",
            "name": event["title"][:65],
            "latitude": event["latitude"],
            "longitude": event["longitude"],
            "severity": event["severity"],
            "score": event["score"],
            "description": f"Estimated from {event['source']} event data. This is a simple prototype score, not a validated impact assessment."
        })

    return {
        "events": unique_events[:100],
        "zones": zones[:100],
        "sources_status": " | ".join(feed_results),
        "generated_at": datetime.now(timezone.utc).isoformat()
    }


@app.get("/api/inventory")
def get_inventory():
    with get_connection() as connection:
        rows = connection.execute(
            "SELECT id, name, quantity, unit, location FROM inventory ORDER BY id DESC"
        ).fetchall()
    return [dict(row) for row in rows]


@app.post("/api/inventory", status_code=201)
def add_inventory(item: ResourceCreate):
    name = item.name.strip()
    unit = item.unit.strip()
    if not name or not unit:
        raise HTTPException(status_code=400, detail="Resource name and unit are required.")
    with get_connection() as connection:
        cursor = connection.execute(
            "INSERT INTO inventory (name, quantity, unit, location) VALUES (?, ?, ?, ?)",
            (name, item.quantity, unit, item.location.strip())
        )
        new_id = cursor.lastrowid
        row = connection.execute(
            "SELECT id, name, quantity, unit, location FROM inventory WHERE id = ?",
            (new_id,)
        ).fetchone()
    return dict(row)


@app.patch("/api/inventory/{item_id}")
def update_inventory(item_id: int, item: ResourceUpdate):
    with get_connection() as connection:
        cursor = connection.execute(
            "UPDATE inventory SET quantity = ? WHERE id = ?",
            (item.quantity, item_id)
        )
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Resource not found.")
        row = connection.execute(
            "SELECT id, name, quantity, unit, location FROM inventory WHERE id = ?",
            (item_id,)
        ).fetchone()
    return dict(row)


@app.delete("/api/inventory/{item_id}")
def delete_inventory(item_id: int):
    with get_connection() as connection:
        cursor = connection.execute("DELETE FROM inventory WHERE id = ?", (item_id,))
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Resource not found.")
    return {"message": "Resource deleted successfully."}
