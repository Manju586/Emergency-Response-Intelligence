MILESTONE 1 - EMERGENCY RESPONSE INTELLIGENCE PLATFORM
=====================================================

WHAT THIS PROTOTYPE CONTAINS
- FastAPI backend
- SQLite relief resource inventory (automatically created)
- Live USGS earthquake GeoJSON feed
- GDACS RSS feed attempt (if reachable)
- Leaflet / OpenStreetMap event map
- Basic educational severity score and impact-zone list
- Add resource, edit quantity and delete resource

IMPORTANT SCOPE LIMIT
This is a student Milestone 1 prototype. The score is a simple heuristic and is NOT an official disaster severity or damage assessment. It does not yet include NDMA, satellite imagery analysis, population density rasters, building footprints, PostGIS, ML demand prediction or logistics optimization. Do not use for real emergency decisions.

FOLDER STRUCTURE
Milestone1_Emergency_Response_Platform/
  index.html
  style.css
  script.js
  README_SETUP.txt
  backend/
    backend.py
    requirements.txt
    inventory.db  (created automatically on first run)

STEP 1 - OPEN THE PROJECT
1. Extract this ZIP file.
2. Open VS Code.
3. Click File > Open Folder.
4. Select the extracted Milestone1_Emergency_Response_Platform folder.
5. Check that index.html, script.js, style.css and backend folder are visible.

STEP 2 - OPEN A TERMINAL
In VS Code click Terminal > New Terminal.
Make sure the terminal is in the main project folder (the folder containing index.html).
If it is not, use cd followed by the path to that folder.

STEP 3 - CREATE A PYTHON VIRTUAL ENVIRONMENT (WINDOWS)
Run these commands one at a time:

  py -m venv .venv
  .venv\Scripts\activate

If PowerShell blocks activation, run this for the current terminal only:
  Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
Then activate again:
  .venv\Scripts\Activate.ps1

If the py command is not found, try:
  python -m venv .venv

STEP 4 - INSTALL BACKEND PACKAGES
Run from the main project folder:

  python -m pip install --upgrade pip
  pip install -r backend/requirements.txt

STEP 5 - START THE BACKEND
Run:

  python -m uvicorn backend.backend:app --reload

Keep this terminal open. You should see a message that the server is running at:
  http://127.0.0.1:8000

Check the API in your browser:
  http://127.0.0.1:8000
API documentation:
  http://127.0.0.1:8000/docs
Health check:
  http://127.0.0.1:8000/api/health

STEP 6 - START THE FRONTEND
1. In VS Code Explorer, right-click index.html.
2. Choose "Open with Live Server".
3. Your browser should open the dashboard (usually http://127.0.0.1:5500).
4. If Live Server is not installed, open Extensions (Ctrl+Shift+X), search "Live Server" by Ritwick Dey, install it, then repeat.

IMPORTANT: Keep BOTH the backend terminal and Live Server running.

STEP 7 - TEST THE FEATURES
1. Check that the top status says API connected.
2. Check the event list and map. USGS events require internet access.
3. GDACS may show unavailable if that external feed is blocked or temporarily down; the dashboard should still show USGS results.
4. Add a resource such as "Blankets", quantity 250, unit "pieces", location "Hyderabad depot".
5. Click Edit quantity and change its quantity.
6. Click Delete to remove it.
7. Refresh the page; inventory should remain saved in SQLite.

TROUBLESHOOTING
- "API unavailable": ensure the backend terminal is still running at port 8000.
- "ModuleNotFoundError": activate .venv and run pip install -r backend/requirements.txt again.
- "python is not recognized": install Python 3.11 or newer and select "Add Python to PATH" during installation. Restart VS Code after installing.
- "Address already in use": stop the other server with Ctrl+C, or use another port and update API_BASE in script.js.
- No events: check internet access and open https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson directly. External feeds can be unavailable temporarily.
- Blank map: internet is needed for OpenStreetMap tiles and Leaflet CDN.

SCREENSHOTS FOR MILESTONE 1
Capture these screenshots after testing:
1. Full dashboard showing the map and statistic cards.
2. Disaster events table with source and severity.
3. Impact zones list.
4. Resource inventory with at least one resource you added.
5. FastAPI /docs page showing the API endpoints.
6. Optional: browser showing a successful API health response.

Save the screenshots in a folder named:
  Pemmanapudi Manju
inside the Google Drive folder shared in your mentor's email. Do not upload them to the root of that Drive folder.

GITHUB SUBMISSION - FOLLOW THE MENTOR'S EMAIL
1. Open your project folder in VS Code.
2. Open Source Control (Ctrl+Shift+G).
3. If Git is not initialized, click Initialize Repository.
4. Create a branch named exactly:
   pemmanapudi_manju_milestone1
5. Commit your files.
6. Publish / push that branch to your GitHub repository. Do NOT push to main or master.
7. Verify on GitHub that the branch name is visible and contains your project files.

Suggested terminal Git commands (replace the remote URL with YOUR repository URL):
  git init
  git switch -c pemmanapudi_manju_milestone1
  git add index.html style.css script.js backend/backend.py backend/requirements.txt README_SETUP.txt
  git commit -m "Complete Milestone 1 disaster ingestion and impact dashboard"
  git remote add origin YOUR_GITHUB_REPOSITORY_URL
  git push -u origin pemmanapudi_manju_milestone1

If your repository already has a remote, do not add it again. Check it with:
  git remote -v

DEADLINE
Your mentor's email says the submission deadline is 16 November 2026. Complete the code push and screenshots before that date.

ACADEMIC HONESTY
Understand each module and be ready to explain it to your mentor. The live feed is external data; inventory is saved locally in SQLite; impact scores are rule-based estimates. Clearly describe what is implemented and what remains future work.
