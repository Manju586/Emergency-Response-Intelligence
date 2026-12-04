
const API_BASE = "http://127.0.0.1:8000/api";

let map;
let mapLayers = [];

// Safely escape HTML
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

// Severity CSS class
function severityClass(level) {
  return String(level || "Low").toLowerCase();
}

// Initialize Leaflet map
function initializeMap() {
  map = L.map("map", {
    zoomControl: true,
    scrollWheelZoom: true,
    preferCanvas: true
  }).setView([20.5937, 78.9629], 3);

  // OpenStreetMap tile layer
  const osmLayer = L.tileLayer(
    "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    {
      subdomains: ["a", "b", "c"],
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
      crossOrigin: true
    }
  );

  osmLayer.addTo(map);

  osmLayer.on("tileerror", function (event) {
    console.warn("Map tile failed to load:", event);
  });

  // Correct map dimensions after page layout
  map.whenReady(() => {
    setTimeout(() => map.invalidateSize(), 300);
  });
}

// Remove old map markers
function clearMapLayers() {
  mapLayers.forEach(layer => map.removeLayer(layer));
  mapLayers = [];
}

// Add disaster event marker
function addEventToMap(event) {
  const latitude = Number(event.latitude);
  const longitude = Number(event.longitude);

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return;
  }

  const severity = String(event.severity || "Low");

  const color =
    severity === "High" ? "#d64545" :
    severity === "Moderate" ? "#e99a24" :
    "#16a36a";

  const marker = L.circleMarker(
    [latitude, longitude],
    {
      radius: 7,
      color: color,
      fillColor: color,
      fillOpacity: 0.8,
      weight: 2
    }
  ).bindPopup(`
    <strong>${escapeHtml(event.title)}</strong>
    <br>
    Source: ${escapeHtml(event.source)}
    <br>
    Severity: ${escapeHtml(severity)}
  `);

  marker.addTo(map);
  mapLayers.push(marker);
}

// Display disaster events
function renderEvents(events) {
  document.getElementById("eventCount").textContent = events.length;

  const tbody = document.getElementById("eventsTable");

  if (!events.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="3" class="empty">
          No disaster events available. Try refreshing later.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = events.slice(0, 30).map(event => `
    <tr>
      <td>
        <div class="event-title">
          ${escapeHtml(event.title)}
        </div>
        <div class="muted">
          ${escapeHtml(event.event_time || "Time unavailable")}
        </div>
      </td>
      <td>${escapeHtml(event.source)}</td>
      <td>
        <span class="severity ${severityClass(event.severity)}">
          ${escapeHtml(event.severity)}
        </span>
      </td>
    </tr>
  `).join("");
}

// Display impact zones
function renderZones(zones) {
  document.getElementById("highCount").textContent =
    zones.filter(zone => zone.severity === "High").length;

  const container = document.getElementById("zonesList");

  if (!zones.length) {
    container.innerHTML = `
      <p class="empty">
        No mappable impact zones are currently available.
      </p>
    `;
    return;
  }

  container.innerHTML = zones.slice(0, 15).map(zone => `
    <article class="zone-item">
      <div class="zone-top">
        <span>${escapeHtml(zone.name)}</span>
        <span class="severity ${severityClass(zone.severity)}">
          ${escapeHtml(zone.severity)} · ${escapeHtml(zone.score)}/100
        </span>
      </div>
      <p>${escapeHtml(zone.description)}</p>
    </article>
  `).join("");
}

// Load disaster data from backend
async function loadDisasters() {
  const status = document.getElementById("apiStatus");

  status.textContent = "Loading disaster feeds…";

  try {
    const response = await fetch(`${API_BASE}/disasters`);

    if (!response.ok) {
      throw new Error("Disaster API returned an error");
    }

    const data = await response.json();
    const events = data.events || [];
    const zones = data.zones || [];

    renderEvents(events);
    renderZones(zones);

    clearMapLayers();
    events.forEach(addEventToMap);

    // Automatically focus on available disaster locations
    const validLocations = events
      .map(event => [
        Number(event.latitude),
        Number(event.longitude)
      ])
      .filter(([lat, lng]) =>
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 && lat <= 90 &&
        lng >= -180 && lng <= 180
      );

    if (validLocations.length > 0) {
      const bounds = L.latLngBounds(validLocations);

      if (bounds.isValid()) {
        map.fitBounds(bounds, {
          padding: [35, 35],
          maxZoom: 5
        });
      }
    }

    map.invalidateSize();

    document.getElementById("lastUpdated").textContent =
      new Date().toLocaleTimeString();

    status.textContent =
      `API connected · ${data.sources_status || "Feeds checked"}`;
    status.closest(".status")?.classList.add("online");
    status.closest(".status")?.classList.remove("online");

  } catch (error) {
    console.error("Disaster loading error:", error);

    status.textContent = "API unavailable · start backend";

    document.getElementById("eventsTable").innerHTML = `
      <tr>
        <td colspan="3" class="empty">
          Could not connect. Start the FastAPI backend and refresh.
        </td>
      </tr>
    `;

    document.getElementById("zonesList").innerHTML = `
      <p class="empty">
        Impact zones will appear after the API connects.
      </p>
    `;
  }
}

// Load relief inventory
async function loadInventory() {
  try {
    const response = await fetch(`${API_BASE}/inventory`);

    if (!response.ok) {
      throw new Error("Could not load inventory");
    }

    const items = await response.json();

    document.getElementById("resourceCount").textContent =
      items.length;

    const tbody = document.getElementById("inventoryTable");

    if (!items.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" class="empty">
            No resources yet. Add your first item above.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = items.map(item => `
      <tr>
        <td>
          <strong>${escapeHtml(item.name)}</strong>
        </td>
        <td>
          ${escapeHtml(item.quantity)} ${escapeHtml(item.unit)}
        </td>
        <td>
          ${escapeHtml(item.location || "Not specified")}
        </td>
        <td>
          <button
            class="small-button"
            onclick="editResource(${Number(item.id)}, ${Number(item.quantity)})">
            Edit quantity
          </button>

          <button
            class="small-button delete-button"
            onclick="deleteResource(${Number(item.id)})">
            Delete
          </button>
        </td>
      </tr>
    `).join("");

  } catch (error) {
    console.error("Inventory loading error:", error);
  }
}

// Edit inventory quantity
async function editResource(id, currentQuantity) {
  const entered = prompt(
    "Enter the new quantity:",
    currentQuantity
  );

  if (entered === null) return;

  const quantity = Number(entered);

  if (!Number.isInteger(quantity) || quantity < 0) {
    alert("Please enter a whole number that is zero or greater.");
    return;
  }

  try {
    const response = await fetch(`${API_BASE}/inventory/${id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ quantity })
    });

    if (!response.ok) {
      throw new Error("Could not update this resource");
    }

    await loadInventory();
    alert("Resource updated successfully.");

  } catch (error) {
    alert(error.message);
  }
}

// Delete inventory item
async function deleteResource(id) {
  if (!confirm("Delete this inventory item?")) return;

  try {
    const response = await fetch(`${API_BASE}/inventory/${id}`, {
      method: "DELETE"
    });

    if (!response.ok) {
      throw new Error("Could not delete this resource");
    }

    await loadInventory();
    alert("Resource deleted successfully.");

  } catch (error) {
    alert(error.message);
  }
}

// Add new inventory item
document.getElementById("resourceForm")
  .addEventListener("submit", async event => {

    event.preventDefault();

    const message = document.getElementById("formMessage");

    const payload = {
      name: document.getElementById("resourceName").value.trim(),
      quantity: Number(
        document.getElementById("resourceQuantity").value
      ),
      unit: document.getElementById("resourceUnit").value.trim(),
      location: document.getElementById("resourceLocation").value.trim()
    };

    try {
      const response = await fetch(`${API_BASE}/inventory`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.detail || "Could not save resource");
      }

      event.target.reset();

      message.textContent = "Resource added successfully.";
      message.style.color = "#08794b";

      await loadInventory();

    } catch (error) {
      message.textContent =
        error.message + " — check that the backend is running.";

      message.style.color = "#b42323";
    }
  });

// Refresh disaster feeds
document.getElementById("refreshBtn")
  .addEventListener("click", loadDisasters);

// Start dashboard
async function startDashboard() {
  initializeMap();

  await Promise.allSettled([
    loadDisasters(),
    loadInventory()
  ]);

  setTimeout(() => {
    map.invalidateSize();
  }, 500);
}

startDashboard();
