from pathlib import Path
from contextlib import contextmanager
from datetime import datetime, timezone, timedelta
import hashlib
import hmac
import json
import secrets
import sqlite3
from typing import Optional
from urllib.parse import urlencode
from urllib.request import urlopen

from fastapi import FastAPI, HTTPException, Depends  # pyright: ignore[reportMissingImports]
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials  # pyright: ignore[reportMissingImports]
from fastapi.staticfiles import StaticFiles  # pyright: ignore[reportMissingImports]
from fastapi.middleware.cors import CORSMiddleware  # pyright: ignore[reportMissingImports]
from pydantic import BaseModel, Field  # pyright: ignore[reportMissingImports]

try:
    from .advanced_modules import calculate_impact_score, estimate_resource_demand, summarize_reports
except ImportError:
    from advanced_modules import calculate_impact_score, estimate_resource_demand, summarize_reports

ROOT = Path(__file__).resolve().parents[1]
FRONTEND = ROOT / "frontend"
DATA = ROOT / "data"
DB_PATH = DATA / "emergency_response.db"
DATA.mkdir(exist_ok=True)

app = FastAPI(
    title="ERIQ | Emergency Response Intelligence",
    description=(
        "A disaster-response decision-support API for event awareness, "
        "impact assessment, resource planning, field missions and reports. "
        "Predictions and scores are estimates and must be field-verified."
    ),
    version="2.1.0",
    docs_url="/api/docs",
    redoc_url="/api/redoc",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
bearer = HTTPBearer(auto_error=False)
TOKENS: dict[str, dict] = {}


@contextmanager
def db():
    con = sqlite3.connect(DB_PATH, timeout=20)
    con.row_factory = sqlite3.Row
    try:
        yield con
        con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()


def init_db():
    with db() as con:
        con.executescript("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            password_salt TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'coordinator',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS resources (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            item TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            depot TEXT NOT NULL,
            data_origin TEXT NOT NULL DEFAULT 'USER',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS missions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            zone TEXT NOT NULL,
            team TEXT NOT NULL,
            task TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Assigned',
            data_origin TEXT NOT NULL DEFAULT 'USER',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS reports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            zone TEXT NOT NULL,
            notes TEXT NOT NULL,
            data_origin TEXT NOT NULL DEFAULT 'USER',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS impact_zones (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            zone_name TEXT NOT NULL,
            disaster_type TEXT NOT NULL,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            affected_population INTEGER NOT NULL,
            hazard_intensity REAL NOT NULL,
            building_damage_pct REAL NOT NULL,
            vulnerability_index REAL NOT NULL,
            accessibility_score REAL NOT NULL,
            impact_score REAL NOT NULL,
            severity TEXT NOT NULL,
            data_origin TEXT NOT NULL DEFAULT 'USER',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        """)
        # Safe, additive migrations for databases created by earlier ERIQ versions.
        for table in ("resources", "missions", "reports", "impact_zones"):
            columns = {row["name"] for row in con.execute(f"PRAGMA table_info({table})")}
            if "data_origin" not in columns:
                con.execute(f"ALTER TABLE {table} ADD COLUMN data_origin TEXT NOT NULL DEFAULT 'USER'")

        # Seed each table only when it is empty. Existing user records are never replaced.
        if con.execute("SELECT COUNT(*) FROM resources").fetchone()[0] == 0:
            con.executemany(
                "INSERT INTO resources(item, quantity, depot, data_origin) VALUES (?, ?, ?, 'DEMO')",
                [
                    ("Food packets", 5000, "Central Relief Depot"),
                    ("Water litres", 12000, "Central Relief Depot"),
                    ("Medical kits", 600, "District Medical Store"),
                    ("Rescue vehicles", 18, "Emergency Fleet Yard"),
                    ("Blankets", 1800, "Central Relief Depot"),
                ],
            )
        if con.execute("SELECT COUNT(*) FROM impact_zones").fetchone()[0] == 0:
            demo_zones = [
                ("Demo - Musi Riverside", "Flood", 17.372, 78.481, 2400, 72, 28, .62, .48),
                ("Demo - Hillview Sector", "Landslide", 17.414, 78.392, 850, 58, 35, .71, .38),
                ("Demo - Central Ward", "Urban flooding", 17.385, 78.487, 5100, 46, 12, .44, .76),
            ]
            for z in demo_zones:
                score = calculate_impact_score(z[5], z[6], z[7], z[8], z[4])
                con.execute("""INSERT INTO impact_zones(
                    zone_name,disaster_type,latitude,longitude,affected_population,
                    hazard_intensity,building_damage_pct,vulnerability_index,
                    accessibility_score,impact_score,severity,data_origin
                ) VALUES(?,?,?,?,?,?,?,?,?,?,?,'DEMO')""",
                (*z[:9], score["impact_score"], score["severity"]))
        if con.execute("SELECT COUNT(*) FROM missions").fetchone()[0] == 0:
            con.executemany(
                "INSERT INTO missions(zone,team,task,status,data_origin) VALUES(?,?,?,?,'DEMO')",
                [
                    ("Demo - Musi Riverside", "Rescue Team Alpha", "Conduct a simulated evacuation-readiness check", "In Progress"),
                    ("Demo - Central Ward", "Medical Unit 2", "Prepare a simulated first-aid distribution point", "Assigned"),
                    ("Demo - Hillview Sector", "Assessment Team", "Complete a simulated access-route inspection", "Completed"),
                ],
            )
        if con.execute("SELECT COUNT(*) FROM reports").fetchone()[0] == 0:
            con.executemany(
                "INSERT INTO reports(zone,notes,data_origin) VALUES(?,?, 'DEMO')",
                [
                    ("Demo - Musi Riverside", "SIMULATED REPORT: Water level observation exercise. Access on the eastern approach is restricted in this scenario. Verify all conditions with field teams."),
                    ("Demo - Central Ward", "SIMULATED REPORT: Planning exercise identified a need to check drinking-water distribution and first-aid availability. No real incident is being reported."),
                    ("Demo - Hillview Sector", "SIMULATED REPORT: Scenario team recommends checking alternate access routes and confirming vulnerable household counts."),
                ],
            )


init_db()


class Credentials(BaseModel):
    username: str = Field(min_length=3, max_length=40)
    password: str = Field(min_length=6, max_length=128)
    role: str = Field(default="coordinator", max_length=30)


class ResourceIn(BaseModel):
    item: str = Field(min_length=2, max_length=100)
    quantity: int = Field(ge=0, le=10_000_000)
    depot: str = Field(min_length=2, max_length=150)


class MissionIn(BaseModel):
    zone: str = Field(min_length=2, max_length=100)
    team: str = Field(min_length=2, max_length=100)
    task: str = Field(min_length=3, max_length=500)


class MissionUpdate(BaseModel):
    status: str = Field(pattern="^(Assigned|In Progress|Completed|On Hold)$")


class ReportIn(BaseModel):
    zone: str = Field(min_length=2, max_length=100)
    notes: str = Field(min_length=3, max_length=3000)


class ImpactZoneIn(BaseModel):
    zone_name: str = Field(min_length=2, max_length=100)
    disaster_type: str = Field(min_length=2, max_length=50)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    affected_population: int = Field(ge=0)
    hazard_intensity: float = Field(ge=0, le=100)
    building_damage_pct: float = Field(ge=0, le=100)
    vulnerability_index: float = Field(ge=0, le=1)
    accessibility_score: float = Field(ge=0, le=1)


class PredictionIn(BaseModel):
    population: int = Field(ge=0)
    severity_score: float = Field(ge=0, le=100)
    vulnerability_index: float = Field(ge=0, le=1)
    accessibility_score: float = Field(ge=0, le=1)


def password_digest(password: str, salt: bytes | None = None):
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 200_000)
    return digest.hex(), salt.hex()


def current_user(credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer)):
    if not credentials or credentials.credentials not in TOKENS:
        raise HTTPException(status_code=401, detail="Please sign in to access this feature.")
    return TOKENS[credentials.credentials]


def rows_as_dict(rows):
    return [dict(row) for row in rows]


@app.get("/api/health", tags=["System"])
def health():
    with db() as con:
        con.execute("SELECT 1")
    return {
        "status": "online",
        "service": "ERIQ API",
        "database": "connected",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "version": app.version,
    }


@app.post("/api/register", tags=["Authentication"])
def register(body: Credentials):
    username = body.username.strip()
    digest, salt = password_digest(body.password)
    with db() as con:
        try:
            cur = con.execute(
                "INSERT INTO users(username,password_hash,password_salt,role) VALUES(?,?,?,?)",
                (username, digest, salt, body.role.lower()),
            )
        except sqlite3.IntegrityError:
            raise HTTPException(status_code=409, detail="That username is already registered.")
        user = {"id": cur.lastrowid, "username": username, "role": body.role.lower()}
    token = secrets.token_urlsafe(32)
    TOKENS[token] = user
    return {"access_token": token, "token_type": "bearer", "user": user}


@app.post("/api/login", tags=["Authentication"])
def login(body: Credentials):
    with db() as con:
        user = con.execute("SELECT * FROM users WHERE username=?", (body.username.strip(),)).fetchone()
    if not user:
        raise HTTPException(status_code=401, detail="Incorrect username or password.")
    digest, _ = password_digest(body.password, bytes.fromhex(user["password_salt"]))
    if not hmac.compare_digest(digest, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Incorrect username or password.")
    profile = {"id": user["id"], "username": user["username"], "role": user["role"]}
    token = secrets.token_urlsafe(32)
    TOKENS[token] = profile
    return {"access_token": token, "token_type": "bearer", "user": profile}


@app.get("/api/me", tags=["Authentication"])
def me(user=Depends(current_user)):
    return user


@app.post("/api/logout", tags=["Authentication"])
def logout(credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer), _user=Depends(current_user)):
    TOKENS.pop(credentials.credentials, None)
    return {"message": "Signed out."}


@app.get("/api/events", tags=["Disaster intelligence"])
def events(days: int = 7, _user=Depends(current_user)):
    """Fetch recent earthquake events from USGS. Demo fallback is explicitly labelled."""
    days = max(1, min(days, 30))
    end = datetime.now(timezone.utc)
    start = end - timedelta(days=days)
    url = "https://earthquake.usgs.gov/fdsnws/event/1/query"
    params = {
        "format": "geojson",
        "starttime": start.strftime("%Y-%m-%d"),
        "endtime": end.strftime("%Y-%m-%d"),
        "minmagnitude": 2.5,
        "orderby": "time",
        "limit": 60,
    }
    try:
        with urlopen(f"{url}?{urlencode(params)}", timeout=12) as response:
            payload = json.load(response)
        items = []
        for feature in payload.get("features", []):
            props = feature.get("properties", {})
            coords = feature.get("geometry", {}).get("coordinates", [None, None, None])
            items.append({
                "id": feature.get("id"),
                "title": props.get("title") or "Earthquake event",
                "place": props.get("place") or "Location unavailable",
                "magnitude": props.get("mag"),
                "severity": "High" if (props.get("mag") or 0) >= 5 else "Moderate" if (props.get("mag") or 0) >= 4 else "Low",
                "time": datetime.fromtimestamp((props.get("time") or 0) / 1000, timezone.utc).isoformat(),
                "latitude": coords[1] if len(coords) > 1 else None,
                "longitude": coords[0] if len(coords) > 1 else None,
                "source": "USGS",
                "url": props.get("url"),
            })
        return {"source": "USGS", "data_mode": "live", "count": len(items), "events": items}
    except Exception:
        return {
            "source": "USGS",
            "data_mode": "unavailable",
            "count": 0,
            "events": [],
            "message": "Live USGS feed could not be reached. Check internet connectivity and retry.",
        }


@app.get("/api/impact-zones", tags=["Impact assessment"])
def get_impact_zones(_user=Depends(current_user)):
    with db() as con:
        rows = con.execute("SELECT * FROM impact_zones ORDER BY id DESC").fetchall()
    return rows_as_dict(rows)


@app.post("/api/impact-zones", tags=["Impact assessment"])
def create_impact_zone(body: ImpactZoneIn, _user=Depends(current_user)):
    assessment = calculate_impact_score(
        body.hazard_intensity, body.building_damage_pct, body.vulnerability_index,
        body.accessibility_score, body.affected_population
    )
    with db() as con:
        cur = con.execute("""
            INSERT INTO impact_zones(
                zone_name,disaster_type,latitude,longitude,affected_population,
                hazard_intensity,building_damage_pct,vulnerability_index,
                accessibility_score,impact_score,severity,data_origin
            ) VALUES(?,?,?,?,?,?,?,?,?,?,?,'USER')
        """, (
            body.zone_name, body.disaster_type, body.latitude, body.longitude,
            body.affected_population, body.hazard_intensity, body.building_damage_pct,
            body.vulnerability_index, body.accessibility_score,
            assessment["impact_score"], assessment["severity"]
        ))
        zone_id = cur.lastrowid
    return {"id": zone_id, **assessment, "zone_name": body.zone_name}


@app.post("/api/predict", tags=["Resource planning"])
def predict(body: PredictionIn, _user=Depends(current_user)):
    result = estimate_resource_demand(
        body.population, body.severity_score, body.vulnerability_index, body.accessibility_score
    )
    with db() as con:
        stock_rows = rows_as_dict(con.execute("SELECT item, SUM(quantity) AS quantity FROM resources GROUP BY item").fetchall())
    stock = {str(row["item"]).strip().lower(): int(row["quantity"] or 0) for row in stock_rows}
    aliases = {
        "food_packets": ("food packets", "food packet", "food"),
        "water_litres": ("water litres", "water liters", "water"),
        "medical_kits": ("medical kits", "medical kit", "medical"),
    }
    comparison = {}
    for key, names in aliases.items():
        available = sum(qty for item, qty in stock.items() if any(name in item for name in names))
        required = int(result[key])
        comparison[key] = {
            "required": required, "available": available,
            "gap": max(0, required - available),
            "status": "Sufficient" if available >= required else "Shortfall",
        }
    result["stock_comparison"] = comparison
    return {"input": body.model_dump(), "prediction": result, "is_estimate": True}


@app.get("/api/resources", tags=["Resource inventory"])
def get_resources(_user=Depends(current_user)):
    with db() as con:
        rows = con.execute("SELECT * FROM resources ORDER BY item, depot").fetchall()
    return rows_as_dict(rows)


@app.post("/api/resources", tags=["Resource inventory"])
def add_resource(body: ResourceIn, _user=Depends(current_user)):
    with db() as con:
        cur = con.execute(
            "INSERT INTO resources(item,quantity,depot,data_origin) VALUES(?,?,?,'USER')",
            (body.item.strip(), body.quantity, body.depot.strip()),
        )
    return {"id": cur.lastrowid, "message": "Inventory item added."}


@app.get("/api/missions", tags=["Field operations"])
def get_missions(_user=Depends(current_user)):
    with db() as con:
        rows = con.execute("SELECT * FROM missions ORDER BY id DESC").fetchall()
    return rows_as_dict(rows)


@app.post("/api/missions", tags=["Field operations"])
def add_mission(body: MissionIn, _user=Depends(current_user)):
    with db() as con:
        cur = con.execute(
            "INSERT INTO missions(zone,team,task,status,data_origin) VALUES(?,?,?,'Assigned','USER')",
            (body.zone.strip(), body.team.strip(), body.task.strip()),
        )
    return {"id": cur.lastrowid, "message": "Mission created."}


@app.patch("/api/missions/{mission_id}", tags=["Field operations"])
def update_mission(mission_id: int, body: MissionUpdate, _user=Depends(current_user)):
    with db() as con:
        cur = con.execute("UPDATE missions SET status=? WHERE id=?", (body.status, mission_id))
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="Mission not found.")
    return {"message": "Mission status updated."}


@app.get("/api/reports", tags=["Field reports"])
def get_reports(_user=Depends(current_user)):
    with db() as con:
        rows = con.execute("SELECT * FROM reports ORDER BY id DESC").fetchall()
    return rows_as_dict(rows)


@app.post("/api/reports", tags=["Field reports"])
def add_report(body: ReportIn, _user=Depends(current_user)):
    with db() as con:
        cur = con.execute("INSERT INTO reports(zone,notes,data_origin) VALUES(?,?, 'USER')", (body.zone.strip(), body.notes.strip()))
    return {"id": cur.lastrowid, "message": "Field report saved."}


@app.get("/api/analytics/summary", tags=["Analytics"])
def analytics_summary(_user=Depends(current_user)):
    with db() as con:
        zones = con.execute("SELECT COUNT(*) FROM impact_zones").fetchone()[0]
        people = con.execute("SELECT COALESCE(SUM(affected_population),0) FROM impact_zones").fetchone()[0]
        missions = con.execute("SELECT COUNT(*) FROM missions").fetchone()[0]
        active = con.execute("SELECT COUNT(*) FROM missions WHERE status IN ('Assigned','In Progress')").fetchone()[0]
        reports = con.execute("SELECT COUNT(*) FROM reports").fetchone()[0]
        resources = con.execute("SELECT COUNT(*) FROM resources").fetchone()[0]
    return {
        "assessed_zones": zones, "people_assessed": people,
        "total_missions": missions, "active_missions": active,
        "field_reports": reports, "inventory_lines": resources,
    }


@app.get("/api/analytics/report-quality", tags=["Analytics"])
def report_quality(_user=Depends(current_user)):
    with db() as con:
        reports = rows_as_dict(con.execute("SELECT * FROM reports ORDER BY id DESC").fetchall())
    return summarize_reports(reports)


@app.get("/api/analytics/insights", tags=["Analytics"])
def analytics_insights(_user=Depends(current_user)):
    """Return transparent operational summaries from records currently in the database."""
    with db() as con:
        zones = rows_as_dict(con.execute("SELECT * FROM impact_zones ORDER BY impact_score DESC").fetchall())
        resources = rows_as_dict(con.execute("SELECT * FROM resources ORDER BY item, depot").fetchall())
        missions = rows_as_dict(con.execute("SELECT * FROM missions").fetchall())
        reports = rows_as_dict(con.execute("SELECT * FROM reports").fetchall())
    severity_order = {"Critical": 4, "High": 3, "Moderate": 2, "Low": 1}
    highest = zones[0] if zones else None
    mission_counts = {status: sum(1 for m in missions if m["status"] == status)
                      for status in ("Assigned", "In Progress", "Completed", "On Hold")}
    return {
        "zone_count": len(zones),
        "people_assessed": sum(int(z.get("affected_population") or 0) for z in zones),
        "severity_counts": {level: sum(1 for z in zones if z.get("severity") == level)
                            for level in ("Critical", "High", "Moderate", "Low")},
        "highest_priority_zone": highest,
        "mission_status": mission_counts,
        "mission_completion_pct": round(100 * mission_counts["Completed"] / len(missions), 1) if missions else 0,
        "report_count": len(reports),
        "demo_records": sum(1 for group in (zones, resources, missions, reports)
                            for row in group if row.get("data_origin") == "DEMO"),
        "data_note": "Summaries reflect saved ERIQ records. DEMO records are simulated examples, not verified incidents."
    }



@app.get("/api/endpoints", tags=["System"])
def endpoint_catalog():
    """Return a catalog of registered API endpoints safely."""

    items = []

    for route in app.routes:
        # Ignore frontend mounts and routes outside the API.
        route_path = getattr(route, "path", "")

        if not route_path.startswith("/api/"):
            continue

        # Some route types, such as Mount, do not have methods.
        route_methods = getattr(route, "methods", None) or set()

        methods = sorted(
            set(route_methods) - {"HEAD", "OPTIONS"}
        )

        items.append({
            "path": route_path,
            "methods": methods,
            "name": getattr(route, "name", "API operation"),
            "description": (
                getattr(route, "summary", None)
                or getattr(route, "description", None)
                or ""
            ).strip(),
        })

    return {
        "api_base": "/api",
        "authentication": "Bearer token for protected endpoints",
        "total_endpoints": len(items),
        "endpoints": items,
    }


# Serve the dashboard after API routes so API handlers take precedence over
# the catch-all static mount.
app.mount("/", StaticFiles(directory=str(FRONTEND), html=True), name="frontend")