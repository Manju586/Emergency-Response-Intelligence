# ERIQ Dashboard 2.1 — Updated Files

This update improves the existing ERIQ dashboard without replacing its core feature set.

## What's improved
- Idempotent sample data for impact zones, missions and field reports, plus the existing inventory seed.
- Every seeded row is marked `DEMO`; user-created rows are marked `USER`.
- A new operational-insights summary and mission completion metric.
- Resource demand estimates now include a stock sufficiency / shortfall comparison.
- Search and filter controls for impact zones, inventory, missions and reports.
- CSV export for impact assessments, inventory, missions and reports.
- Clear provenance labels so simulated data is not mistaken for live incidents.

## Important database behaviour
- Existing users, password hashes, and saved operational records are preserved.
- The database migration only adds a `data_origin` column if it is missing.
- Demo rows are inserted only when the corresponding table is empty.
- The sample zones and reports are simulated training records, not real incidents.
- No demo login account is created.

## Install / replace
Copy these files into your existing project, keeping this structure:

- `backend/main.py` → replace your existing `backend/main.py`
- `backend/advanced_modules.py` → replace your existing helper file
- `frontend/index.html` → replace your existing frontend HTML
- `frontend/style.css` → replace your existing CSS
- `frontend/app.js` → replace your existing JavaScript

Back up your project folder before replacing files. Do not delete `data/emergency_response.db`.

## Run on Windows PowerShell
Open PowerShell in your project folder and run:

```powershell
python -m uvicorn backend.main:app --reload
```

Then open:
- Dashboard: http://127.0.0.1:8000
- API docs: http://127.0.0.1:8000/api/docs
- Health: http://127.0.0.1:8000/api/health

If your current project uses `python -m uvicorn main:app --reload` from inside the backend folder, keep using that existing command instead.

After restarting, sign in using your existing account. The backend uses in-memory session tokens, so a restart may require signing in again.

## Notes
- The event feed remains the existing live USGS earthquake integration. If USGS cannot be reached, the UI should report it as unavailable.
- Resource estimates are rule-based planning estimates, not validated AI predictions.
- Stock comparisons only compare the estimate with inventory currently recorded in the ERIQ database. They do not reserve or dispatch inventory.
