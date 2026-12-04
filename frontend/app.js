const API="/api";
let token=localStorage.getItem("eriq_token")||"";
let user=null, map=null, mapLayer=null;
const $=id=>document.getElementById(id);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt=v=>Number(v||0).toLocaleString("en-IN");
const date=v=>v?new Date(v).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"}):"Time unavailable";
function message(id,text,kind="info"){const el=$(id);if(el){el.textContent=text;el.className="notice "+kind;}}
async function api(path,options={}){
  const headers={"Content-Type":"application/json",...(options.headers||{})};
  if(token)headers.Authorization=`Bearer ${token}`;
  const res=await fetch(API+path,{...options,headers});
  const data=await res.json().catch(()=>({detail:"Server returned an unreadable response."}));
  if(!res.ok)throw new Error(data.detail||`Request failed (${res.status})`);
  return data;
}
function authMessage(t){$("authMessage").textContent=t;$("authMessage").classList.remove("hidden");}
function showApp(profile){
  user=profile;$("authScreen").classList.add("hidden");$("app").classList.remove("hidden");
  $("userName").textContent=profile.username;$("userRole").textContent=profile.role.replaceAll("_"," ");
  $("avatar").textContent=profile.username.slice(0,1).toUpperCase();
  navigate("overview");refreshAll();
}
function showAuth(){ $("app").classList.add("hidden");$("authScreen").classList.remove("hidden"); }
$("switchAuth").addEventListener("click",()=>{
  const registering=$("registerForm").classList.contains("hidden");
  $("loginForm").classList.toggle("hidden",registering);$("registerForm").classList.toggle("hidden",!registering);
  $("authHeading").textContent=registering?"Create your workspace account":"Welcome back";
  $("authSub").textContent=registering?"A few details to set up your ERIQ access.":"Sign in to continue to your response workspace.";
  $("switchLabel").textContent=registering?"Already registered?":"New to ERIQ?";
  $("switchAuth").textContent=registering?"Sign in":"Create an account";$("authMessage").classList.add("hidden");
});
$("loginForm").addEventListener("submit",async e=>{e.preventDefault();try{const d=await api("/login",{method:"POST",body:JSON.stringify({username:$("loginUsername").value,password:$("loginPassword").value})});token=d.access_token;localStorage.setItem("eriq_token",token);showApp(d.user);}catch(err){authMessage(err.message);}});
$("registerForm").addEventListener("submit",async e=>{e.preventDefault();try{const d=await api("/register",{method:"POST",body:JSON.stringify({username:$("registerUsername").value,password:$("registerPassword").value,role:$("registerRole").value})});token=d.access_token;localStorage.setItem("eriq_token",token);showApp(d.user);}catch(err){authMessage(err.message);}});
$("logout").addEventListener("click",async()=>{try{await api("/logout",{method:"POST"});}catch{}token="";user=null;localStorage.removeItem("eriq_token");showAuth();});
function navigate(page){
  document.querySelectorAll(".page").forEach(p=>p.classList.toggle("active",p.id===`page-${page}`));
  document.querySelectorAll(".nav-link").forEach(b=>b.classList.toggle("active",b.dataset.page===page));
  const label=({overview:"Overview",events:"Disaster intelligence",impact:"Impact assessment",prediction:"Resource prediction",resources:"Resource inventory",missions:"Field operations",reports:"Field reports",api:"API explorer"})[page];
  $("crumb").textContent=label;$("pageHeading").textContent=page==="overview"?"Emergency overview":label;
  $("sidebar").classList.remove("open");
  if(page==="impact")setTimeout(initMap,100);
  if(page==="api")loadEndpoints();
}
document.querySelectorAll(".nav-link").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.page)));
document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.go)));
$("menuToggle").addEventListener("click",()=>$("sidebar").classList.toggle("open"));
async function loadHealth(){
  try{const h=await fetch("/api/health").then(r=>r.json());$("connection").classList.remove("offline");$("connection").innerHTML='<span class="pulse"></span> API connected';$("healthBox").innerHTML=`<div class="health-line"><span>API service</span><b>${esc(h.status)}</b></div><div class="health-line"><span>Database</span><b>${esc(h.database)}</b></div><div class="health-line"><span>Version</span><b>${esc(h.version)}</b></div><div class="health-line"><span>Checked</span><b>${date(h.timestamp)}</b></div>`;}catch{$("connection").classList.add("offline");$("connection").textContent="API unavailable";$("healthBox").textContent="Backend unavailable. Start the FastAPI server and refresh.";}
}
async function loadSummary(){const s=await api("/analytics/summary");$("statZones").textContent=fmt(s.assessed_zones);$("statPeople").textContent=fmt(s.people_assessed);$("statMissions").textContent=fmt(s.active_missions);$("statResources").textContent=fmt(s.inventory_lines);}
function severityTag(s){return `<span class="tag severity-${String(s||"low").toLowerCase()}">${esc(s||"Unknown")}</span>`;}
function renderEvents(events,target){
  if(!events.length){$(target).innerHTML='<div class="empty">No live events were returned for this period.</div>';return;}
  $(target).innerHTML=events.map(ev=>`<div class="${target==="overviewEvents"?"event-row":"event-card"}"><div class="event-symbol">⌁</div><div style="min-width:0;flex:1"><h4>${esc(ev.title||"Earthquake event")}</h4><p>${esc(ev.place||"Location unavailable")} · ${date(ev.time)}</p><div class="event-meta">${severityTag(ev.severity)}<span class="tag">M ${ev.magnitude??"—"}</span><span class="tag">${esc(ev.source||"Unknown source")}</span>${ev.url?`<a href="${esc(ev.url)}" target="_blank" rel="noreferrer">Source ↗</a>`:""}</div></div></div>`).join("");
}
async function loadEvents(){
  const d=await api("/events?days=7");renderEvents(d.events||[],"overviewEvents");renderEvents(d.events||[],"eventsList");
  $("eventMode").textContent=d.data_mode==="live"?"Live USGS feed":"USGS feed unavailable";
  $("eventMeta").textContent=`${d.count||0} events · last 7 days`;
  message("eventNotice",d.data_mode==="live"?"Events are retrieved from the USGS public earthquake feed. Open an event source link to verify details.":d.message||"Feed unavailable.","info");
}
function initMap(){
  if(map||!window.L)return;
  map=L.map("impactMap").setView([20.5937,78.9629],5);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OpenStreetMap contributors",maxZoom:18}).addTo(map);
  mapLayer=L.layerGroup().addTo(map);loadImpact();
}
function renderImpact(zones){
  $("impactTable").innerHTML=zones.length?`<table><thead><tr><th>Zone</th><th>Hazard</th><th>Population</th><th>Score</th><th>Severity</th></tr></thead><tbody>${zones.map(z=>`<tr><td>${esc(z.zone_name)}</td><td>${esc(z.disaster_type)}</td><td>${fmt(z.affected_population)}</td><td><b>${z.impact_score}</b></td><td>${severityTag(z.severity)}</td></tr>`).join("")}</tbody></table>`:'<div class="empty">No impact zones recorded yet.</div>';
  if(mapLayer){mapLayer.clearLayers();zones.forEach(z=>{if(z.latitude==null||z.longitude==null)return;const color=({Critical:"#d95161",High:"#e27a43",Moderate:"#e2a23f",Low:"#20a77e"})[z.severity]||"#4e86d9";L.circleMarker([z.latitude,z.longitude],{radius:9,color,fillColor:color,fillOpacity:.65}).bindPopup(`<b>${esc(z.zone_name)}</b><br>${esc(z.severity)} · Score ${z.impact_score}<br>Population: ${fmt(z.affected_population)}`).addTo(mapLayer);});}
}
async function loadImpact(){const z=await api("/impact-zones");renderImpact(z);}
$("impactForm").addEventListener("submit",async e=>{e.preventDefault();const payload={zone_name:$("zoneName").value,disaster_type:$("disasterType").value,latitude:+$("latitude").value,longitude:+$("longitude").value,affected_population:+$("populationImpact").value,hazard_intensity:+$("hazard").value,building_damage_pct:+$("damage").value,vulnerability_index:+$("vulnerability").value,accessibility_score:+$("accessibility").value};try{const d=await api("/impact-zones",{method:"POST",body:JSON.stringify(payload)});$("impactResult").classList.remove("hidden");$("impactResult").innerHTML=`<b>Assessment saved · ${esc(d.severity)} risk</b><br>Impact score: ${d.impact_score}/100<br><small>${esc(d.method)}</small>`;await loadImpact();await loadSummary();await loadInsights();}catch(err){message("impactResult",err.message,"error");$("impactResult").classList.remove("hidden");}});
$("refreshImpact").addEventListener("click",()=>loadImpact().catch(e=>alert(e.message)));
$("predictionForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const payload={population:+$("predPopulation").value,severity_score:+$("predSeverity").value,vulnerability_index:+$("predVulnerability").value,accessibility_score:+$("predAccessibility").value};
  try{
    const d=await api("/predict",{method:"POST",body:JSON.stringify(payload)});
    const p=d.prediction;
    const cards=[["Food packets",p.food_packets],["Water (litres)",p.water_litres],["Medical kits",p.medical_kits],["Shelter capacity",p.shelter_capacity]];
    const comp=p.stock_comparison||{};
    const stockRows=[["Food packets","food_packets"],["Water litres","water_litres"],["Medical kits","medical_kits"]];
    $("predictionResult").innerHTML=cards.map(([k,v])=>`<div class="prediction-item"><span>${k}</span><b>${fmt(v)}</b></div>`).join("")+
      `<div class="prediction-note">${esc(p.method)}<br>${safeList(p.assumptions).map(esc).join(" · ")}</div>`+
      `<div class="stock-comparison"><b>Inventory readiness check</b>${stockRows.map(([label,key])=>{const x=comp[key];return x?`<div class="stock-gap-row"><span>${label}</span><b>${fmt(x.available)} available / ${fmt(x.required)} required</b><em class="${x.status==="Sufficient"?"ok":"gap"}">${x.status}${x.gap?` · short by ${fmt(x.gap)}`:""}</em></div>`:"";}).join("")}<small>Compared with quantities recorded in ERIQ. This check does not reserve or dispatch stock.</small></div>`;
  }catch(err){$("predictionResult").textContent=err.message;}
});
async function loadResources(){const d=await api("/resources");$("resourceTable").innerHTML=d.length?`<table><thead><tr><th>Resource</th><th>Quantity</th><th>Depot</th><th>Recorded</th></tr></thead><tbody>${d.map(r=>`<tr><td><b>${esc(r.item)}</b></td><td>${fmt(r.quantity)}</td><td>${esc(r.depot)}</td><td>${date(r.created_at)}</td></tr>`).join("")}</tbody></table>`:'<div class="empty">No inventory items yet.</div>';}
$("resourceForm").addEventListener("submit",async e=>{e.preventDefault();try{await api("/resources",{method:"POST",body:JSON.stringify({item:$("resourceItem").value,quantity:+$("resourceQuantity").value,depot:$("resourceDepot").value})});$("resourceForm").reset();$("resourceMessage").textContent="Inventory item added successfully.";await loadResources();await loadSummary();await loadInsights();}catch(err){$("resourceMessage").textContent=err.message;}});
$("refreshResources").addEventListener("click",()=>loadResources().catch(e=>alert(e.message)));
async function loadMissions(){const d=await api("/missions");$("missionList").innerHTML=d.length?d.map(m=>`<div class="mission-card"><div><h4>${esc(m.zone)} · ${esc(m.team)}</h4><p>${esc(m.task)}<br>Created ${date(m.created_at)}</p></div><div class="mission-controls"><span class="tag">${esc(m.status)}</span><select aria-label="Update mission ${m.id}" data-mission="${m.id}"><option ${m.status==="Assigned"?"selected":""}>Assigned</option><option ${m.status==="In Progress"?"selected":""}>In Progress</option><option ${m.status==="Completed"?"selected":""}>Completed</option><option ${m.status==="On Hold"?"selected":""}>On Hold</option></select></div></div>`).join(""):'<div class="empty">No missions created yet.</div>';
  document.querySelectorAll("[data-mission]").forEach(sel=>sel.addEventListener("change",async()=>{try{await api(`/missions/${sel.dataset.mission}`,{method:"PATCH",body:JSON.stringify({status:sel.value})});await loadMissions();await loadSummary();await loadInsights();}catch(e){alert(e.message);}}));
}
$("missionForm").addEventListener("submit",async e=>{e.preventDefault();try{await api("/missions",{method:"POST",body:JSON.stringify({zone:$("missionZone").value,team:$("missionTeam").value,task:$("missionTask").value})});$("missionForm").reset();$("missionMessage").textContent="Mission created.";await loadMissions();await loadSummary();await loadInsights();}catch(err){$("missionMessage").textContent=err.message;}});
$("refreshMissions").addEventListener("click",()=>loadMissions().catch(e=>alert(e.message)));
async function loadReports(){const d=await api("/reports");$("reportList").innerHTML=d.length?d.map(r=>`<div class="report-card"><h4>${esc(r.zone)}</h4><p>${esc(r.notes)}</p><small>Submitted ${date(r.created_at)}</small></div>`).join(""):'<div class="empty">No field reports submitted yet.</div>';const q=await api("/analytics/report-quality");$("reportQuality").innerHTML=`<div class="health-line"><span>Total reports</span><b>${q.total_reports}</b></div><div class="health-line"><span>Average completeness</span><b>${q.average_completeness_score}%</b></div><p>${esc(q.note)}</p>`;}
$("reportForm").addEventListener("submit",async e=>{e.preventDefault();try{await api("/reports",{method:"POST",body:JSON.stringify({zone:$("reportZone").value,notes:$("reportNotes").value})});$("reportForm").reset();$("reportMessage").textContent="Field report saved.";await loadReports();await loadSummary();await loadInsights();}catch(err){$("reportMessage").textContent=err.message;}});
$("refreshReports").addEventListener("click",()=>loadReports().catch(e=>alert(e.message)));
const endpointDocs=[
["GET","/health","System","Check whether the API and SQLite database are reachable.","Public"],
["POST","/register","Authentication","Create a user account and receive a Bearer access token.","Public · JSON: username, password, role"],
["POST","/login","Authentication","Verify credentials and receive an access token.","Public · JSON: username, password"],
["GET","/me","Authentication","Return the signed-in user's profile.","Bearer token"],
["POST","/logout","Authentication","Invalidate the current in-memory session token.","Bearer token"],
["GET","/events?days=7","Disaster intelligence","Retrieve recent earthquake events from the USGS public feed.","Bearer token · days: 1–30"],
["GET","/impact-zones","Impact assessment","List saved impact-zone assessments.","Bearer token"],
["POST","/impact-zones","Impact assessment","Calculate and save a weighted impact score for a zone.","Bearer token · see JSON example"],
["POST","/predict","Resource planning","Estimate food, water, medical-kit and shelter requirements.","Bearer token · population, severity_score, vulnerability_index, accessibility_score"],
["GET","/resources","Resource inventory","List recorded stock items and depots.","Bearer token"],
["POST","/resources","Resource inventory","Add an item to inventory.","Bearer token · item, quantity, depot"],
["GET","/missions","Field operations","List response missions.","Bearer token"],
["POST","/missions","Field operations","Create a mission with initial Assigned status.","Bearer token · zone, team, task"],
["PATCH","/missions/{id}","Field operations","Change mission status.","Bearer token · status"],
["GET","/reports","Field reports","List field observations.","Bearer token"],
["POST","/reports","Field reports","Save a new situation report.","Bearer token · zone, notes"],
["GET","/analytics/summary","Analytics","Return dashboard totals from saved records.","Bearer token"],
["GET","/analytics/report-quality","Analytics","Calculate report completeness indicators, not truthfulness.","Bearer token"],
["GET","/endpoints","System","Return the API endpoint catalogue as JSON.","Public"],
]
async function loadEndpoints(){
  $("endpointDirectory").innerHTML=endpointDocs.map(([m,p,g,d,a])=>`<div class="endpoint"><span class="method ${m.toLowerCase()}">${m}</span><div><b>/api${p}</b><p>${esc(d)}</p><small>${esc(g)} · ${esc(a)}</small></div></div>`).join("");
}
$("copyExample").addEventListener("click",async()=>{try{await navigator.clipboard.writeText($("impactExample").textContent);$("copyExample").textContent="Copied ✓";setTimeout(()=>$("copyExample").textContent="Copy JSON",1400);}catch{$("copyExample").textContent="Select and copy";}});
$("refreshEvents").addEventListener("click",()=>loadEvents().catch(e=>message("eventNotice",e.message,"error")));
$("refreshAll").addEventListener("click",refreshAll);
async function refreshAll(){
  await loadHealth();
  try{await Promise.all([loadSummary(),loadEvents(),loadResources(),loadMissions(),loadReports()]);}
  catch(err){console.error(err);}
  if(map)await loadImpact().catch(console.error);
}
async function start(){
  if(!token){showAuth();return;}
  try{const profile=await api("/me");showApp(profile);}catch{token="";localStorage.removeItem("eriq_token");showAuth();}
}

// ERIQ dashboard enhancement layer: client-side filters, data provenance and stock-aware planning.
let eriqCache = {zones:[], resources:[], missions:[], reports:[]};
const originTag = row => `<span class="origin-tag ${row.data_origin==="DEMO"?"demo":"user"}">${row.data_origin==="DEMO"?"DEMO DATA":"USER RECORD"}</span>`;
const safeList = value => Array.isArray(value) ? value : [];

async function loadInsights(){
  try {
    const d = await api("/analytics/insights");
    const highest = d.highest_priority_zone;
    $("insightsGrid").innerHTML = `
      <div class="insight-tile"><small>PEOPLE ASSESSED</small><strong>${fmt(d.people_assessed)}</strong><span>Across ${fmt(d.zone_count)} saved zones</span></div>
      <div class="insight-tile"><small>HIGHEST PRIORITY</small><strong>${highest?esc(highest.severity):"—"}</strong><span>${highest?esc(highest.zone_name):"No assessments recorded"}</span></div>
      <div class="insight-tile"><small>MISSION COMPLETION</small><strong>${fmt(d.mission_completion_pct)}%</strong><span>${fmt(d.mission_status.Completed)} of ${fmt(Object.values(d.mission_status).reduce((a,b)=>a+b,0))} marked completed</span></div>
      <div class="insight-tile"><small>REPORTS SAVED</small><strong>${fmt(d.report_count)}</strong><span>${fmt(d.demo_records)} demonstration records across modules</span></div>
      <div class="severity-breakdown">${Object.entries(d.severity_counts).map(([k,v])=>`<span>${esc(k)} <b>${fmt(v)}</b></span>`).join("")}</div>`;
    $("insightsNote").textContent=d.data_note;
  } catch(e) {
    $("insightsGrid").innerHTML=`<div class="empty">Insights unavailable: ${esc(e.message)}</div>`;
  }
}
async function loadSummary(){
  const s=await api("/analytics/summary");
  $("statZones").textContent=fmt(s.assessed_zones);
  $("statPeople").textContent=fmt(s.people_assessed);
  $("statMissions").textContent=fmt(s.active_missions);
  $("statResources").textContent=fmt(s.inventory_lines);
}
function renderImpact(zones){
  eriqCache.zones=zones;
  const q=($("impactSearch")?.value||"").toLowerCase();
  const severity=$("impactSeverity")?.value||"";
  const rows=zones.filter(z=>(!q||`${z.zone_name} ${z.disaster_type}`.toLowerCase().includes(q))&&(!severity||z.severity===severity));
  $("impactTable").innerHTML=rows.length?`<table><thead><tr><th>Zone / origin</th><th>Disaster</th><th>Population</th><th>Impact score</th><th>Severity</th></tr></thead><tbody>${rows.map(z=>`<tr><td><b>${esc(z.zone_name)}</b><br>${originTag(z)}</td><td>${esc(z.disaster_type)}</td><td>${fmt(z.affected_population)}</td><td><b>${Number(z.impact_score).toFixed(1)}/100</b></td><td>${severityTag(z.severity)}</td></tr>`).join("")}</tbody></table>`:'<div class="empty">No assessments match this filter.</div>';
  if(mapLayer){mapLayer.clearLayers();zones.forEach(z=>{if(z.latitude==null||z.longitude==null)return;const color=({Critical:"#d95161",High:"#e27a43",Moderate:"#e2a23f",Low:"#20a77e"})[z.severity]||"#4e86d9";L.circleMarker([z.latitude,z.longitude],{radius:z.data_origin==="DEMO"?7:10,color,fillColor:color,fillOpacity:.65,dashArray:z.data_origin==="DEMO"?"4 4":null}).bindPopup(`<b>${esc(z.zone_name)}</b><br>${originTag(z)}<br>${esc(z.severity)} · Score ${z.impact_score}<br>Population: ${fmt(z.affected_population)}`).addTo(mapLayer);});}
}
async function loadImpact(){const z=await api("/impact-zones");renderImpact(z);}
async function loadResources(){
  const d=await api("/resources");eriqCache.resources=d;
  const q=($("resourceSearch")?.value||"").toLowerCase();
  const rows=d.filter(r=>!q||`${r.item} ${r.depot}`.toLowerCase().includes(q));
  $("resourceTable").innerHTML=rows.length?`<table><thead><tr><th>Resource / origin</th><th>Quantity</th><th>Depot</th><th>Recorded</th></tr></thead><tbody>${rows.map(r=>`<tr><td><b>${esc(r.item)}</b><br>${originTag(r)}</td><td><b>${fmt(r.quantity)}</b></td><td>${esc(r.depot)}</td><td>${date(r.created_at)}</td></tr>`).join("")}</tbody></table>`:'<div class="empty">No inventory items match this search.</div>';
}
async function loadMissions(){
  const d=await api("/missions");eriqCache.missions=d;
  const q=($("missionSearch")?.value||"").toLowerCase(), status=$("missionStatusFilter")?.value||"";
  const rows=d.filter(m=>(!q||`${m.zone} ${m.team} ${m.task}`.toLowerCase().includes(q))&&(!status||m.status===status));
  $("missionList").innerHTML=rows.length?rows.map(m=>`<div class="mission-card"><div><h4>${esc(m.zone)} · ${esc(m.team)}</h4><p>${esc(m.task)}<br>Created ${date(m.created_at)}<br>${originTag(m)}</p></div><div class="mission-controls"><span class="tag">${esc(m.status)}</span><select aria-label="Update mission ${m.id}" data-mission="${m.id}"><option ${m.status==="Assigned"?"selected":""}>Assigned</option><option ${m.status==="In Progress"?"selected":""}>In Progress</option><option ${m.status==="Completed"?"selected":""}>Completed</option><option ${m.status==="On Hold"?"selected":""}>On Hold</option></select></div></div>`).join(""):'<div class="empty">No missions match this filter.</div>';
  document.querySelectorAll("[data-mission]").forEach(sel=>sel.addEventListener("change",async()=>{try{await api(`/missions/${sel.dataset.mission}`,{method:"PATCH",body:JSON.stringify({status:sel.value})});await loadMissions();await loadSummary();await loadInsights();await loadInsights();}catch(e){alert(e.message);}}));
}
async function loadReports(){
  const d=await api("/reports");eriqCache.reports=d;
  const q=($("reportSearch")?.value||"").toLowerCase();
  const rows=d.filter(r=>!q||`${r.zone} ${r.notes}`.toLowerCase().includes(q));
  $("reportList").innerHTML=rows.length?rows.map(r=>`<div class="report-card"><h4>${esc(r.zone)} ${originTag(r)}</h4><p>${esc(r.notes)}</p><small>Submitted ${date(r.created_at)}</small></div>`).join(""):'<div class="empty">No reports match this search.</div>';
  const quality=await api("/analytics/report-quality");
  $("reportQuality").innerHTML=`<div class="health-line"><span>Total reports</span><b>${quality.total_reports}</b></div><div class="health-line"><span>Average completeness</span><b>${quality.average_completeness_score}%</b></div><p>${esc(quality.note)}</p>`;
}
async function refreshAll(){
  await loadHealth();
  const results=await Promise.allSettled([loadSummary(),loadEvents(),loadResources(),loadMissions(),loadReports(),loadInsights()]);
  const failed=results.filter(r=>r.status==="rejected");
  if(failed.length)console.warn("Some ERIQ panels could not refresh:",failed.map(x=>x.reason));
  if(map)await loadImpact().catch(console.error);
}
$("impactSearch")?.addEventListener("input",()=>renderImpact(eriqCache.zones));
$("impactSeverity")?.addEventListener("change",()=>renderImpact(eriqCache.zones));
$("resourceSearch")?.addEventListener("input",()=>{const q=$("resourceSearch").value.toLowerCase();const rows=eriqCache.resources.filter(r=>`${r.item} ${r.depot}`.toLowerCase().includes(q));$("resourceTable").innerHTML=rows.length?`<table><thead><tr><th>Resource / origin</th><th>Quantity</th><th>Depot</th><th>Recorded</th></tr></thead><tbody>${rows.map(r=>`<tr><td><b>${esc(r.item)}</b><br>${originTag(r)}</td><td>${fmt(r.quantity)}</td><td>${esc(r.depot)}</td><td>${date(r.created_at)}</td></tr>`).join("")}</tbody></table>`:'<div class="empty">No stock matches this search.</div>';});
$("missionSearch")?.addEventListener("input",()=>loadMissions().catch(e=>console.error(e)));
$("missionStatusFilter")?.addEventListener("change",()=>loadMissions().catch(e=>console.error(e)));
$("reportSearch")?.addEventListener("input",()=>{const q=$("reportSearch").value.toLowerCase();const rows=eriqCache.reports.filter(r=>`${r.zone} ${r.notes}`.toLowerCase().includes(q));$("reportList").innerHTML=rows.length?rows.map(r=>`<div class="report-card"><h4>${esc(r.zone)} ${originTag(r)}</h4><p>${esc(r.notes)}</p><small>Submitted ${date(r.created_at)}</small></div>`).join(""):'<div class="empty">No reports match this search.</div>';});


function exportRows(filename, rows, columns){
  if(!rows.length){alert("There are no records to export.");return;}
  const quote=v=>`"${String(v??"").replace(/"/g,'""')}"`;
  const csv=[columns.map(c=>quote(c.label)).join(","),...rows.map(row=>columns.map(c=>quote(row[c.key])).join(","))].join("\r\n");
  const blob=new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob),a=document.createElement("a");
  a.href=url;a.download=filename;a.click();URL.revokeObjectURL(url);
}
document.querySelectorAll("[data-export]").forEach(button=>button.addEventListener("click",()=>{
  const type=button.dataset.export;
  const config={
    impact:["eriq-impact-assessments.csv",eriqCache.zones,[["zone_name","Zone"],["disaster_type","Disaster"],["affected_population","Affected population"],["impact_score","Impact score"],["severity","Severity"],["data_origin","Data origin"],["created_at","Created at"]]],
    resources:["eriq-resource-inventory.csv",eriqCache.resources,[["item","Resource"],["quantity","Quantity"],["depot","Depot"],["data_origin","Data origin"],["created_at","Created at"]]],
    missions:["eriq-field-missions.csv",eriqCache.missions,[["zone","Zone"],["team","Team"],["task","Task"],["status","Status"],["data_origin","Data origin"],["created_at","Created at"]]],
    reports:["eriq-field-reports.csv",eriqCache.reports,[["zone","Zone"],["notes","Notes"],["data_origin","Data origin"],["created_at","Created at"]]]
  }[type];
  if(config)exportRows(config[0],config[1],config[2].map(([key,label])=>({key,label})));
}));

start();
