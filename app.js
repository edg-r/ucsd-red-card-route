(() => {
"use strict";
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem("rcr3-" + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("rcr3-" + k, JSON.stringify(v)); } catch { /* private mode: keep in memory */ } }
};

let data, stops, breakStop, extra = [];
let size = String(store.get("size", "350"));
if (!["300", "350", "400"].includes(size)) size = "350";
const done = new Set(store.get("done", []));
let skipped = store.get("skipped", []);
let metDone = store.get("met", false);

/* Display names: spell out building and program abbreviations from the data. */
const STOP_NAMES = {
  "CSE Building": "Computer Science and Engineering Building",
  "SERF": "Science and Engineering Research Facility (SERF)"
};
const UNIT_NAMES = {
  "Cognitive Science (incl. Lang. & Comm. Disorders)": "Cognitive Science (including Language and Communicative Disorders)",
  "Mathematics (incl. CSME, Math & Science Ed)": "Mathematics (including Computational Science, Mathematics and Engineering; Math and Science Education)",
  "Chemistry & Biochemistry / BMB": "Chemistry and Biochemistry / Biochemistry and Molecular Biophysics",
  "Data Science (HDSI)": "Halıcıoğlu Data Science Institute (HDSI)",
  "Mechanical & Aerospace Eng. / Materials Science": "Mechanical and Aerospace Engineering / Materials Science",
  "Bioengineering + Bioinformatics (BISB)": "Bioengineering, plus Bioinformatics and Systems Biology"
};
const ROOMS = {
  "AHB 0251": "Arts and Humanities Building 0251", "AHB 0475": "Arts and Humanities Building 0475",
  "AHB 8th floor": "Arts and Humanities Building, 8th floor",
  "SSPEB 0503 (5th floor)": "Public Engagement Building 0503, 5th floor",
  "SSPEB 0322 (3rd floor)": "Public Engagement Building 0322, 3rd floor"
};
const ABBR = [
  [/\bUCSD\b/g, "UC San Diego"], [/\bSDSU\b/g, "San Diego State University"], [/\bMCC\b/g, "Media Center and Communication"],
  [/\bMAE\/MATS\b/g, "Mechanical and Aerospace Engineering and Materials Science"], [/\bMAE\b/g, "Mechanical and Aerospace Engineering"],
  [/\bCSE\b/g, "Computer Science and Engineering"], [/\bMSED\b/g, "Math and Science Education"], [/\bSSB\b/g, "Social Sciences Building"],
  [/\bHDSI\b/g, "Data Science Institute"], [/\bCAO\b/g, "Chief administrative officer"], [/\bMFA\b/g, "Master of Fine Arts"],
  [/\bMPH\b/g, "Master of Public Health"], [/\bMAS\b/g, "Master of Advanced Studies"], [/\bMS\b/g, "Master of Science"],
  [/\bMA\b/g, "Master of Arts"], [/\bMD\b/g, "Doctor of Medicine"], [/\bCSV\b/g, "this list"], [/\bUC Irvine\b/g, "University of California, Irvine"]
];
const plain = s => ABBR.reduce((t, [re, to]) => t.replace(re, to), String(s || ""))
  .replace(/Merge with the standard Cognitive Science stop if it is already in the master route\.\s*/, "");

/* Posted office hours that conflict, or nearly conflict, with the arrival estimate. */
const HEADS_UP = {};
/* Graduate headcounts for offices that did not fit the route (route.json omits them there). */
const OVERFLOW_GRAD = {"Latin American Studies": 12, "Theatre and Dance": 42, "Music": 36,
  "Biomedical Sciences Graduate Program": 163, "Medical Scientist Training Program": 0, "Physician Assistant Program": 59, "Astronomy and Astrophysics": 29};
/* Offices with no headcount in the census pull. */
const NO_COUNT = {
  "Urban Studies and Planning": "No headcount was captured for this department, so it gets only the 3-card minimum. Add a few from your reserve."
};

const unitName = o => UNIT_NAMES[o.unit] || o.unit;
const roomName = o => ROOMS[o.room] || (/^\d[\d.A-Z]*($| )/.test(o.room) && !/floor/.test(o.room) ? "Room " + o.room : o.room);
const stopName = s => STOP_NAMES[s.name] || s.name;
const key = (s, o) => s.n + ":" + o.unit;
const cardsAt = s => s.offices.reduce((a, o) => a + o.cards[size], 0);
const isDone = s => s.offices.every(o => done.has(key(s, o)));
const mapsTo = p => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=bicycling`;
const mapsFor = p => p.gmaps || mapsTo(p);
const timed = s => /\d/.test(s.arrive);
const when = s => timed(s) ? "about " + s.arrive : "during lunch";
const walks = s => (s.gmaps || "").includes("travelmode=walking");
const xkey = o => "x:" + o.unit;
const startName = () => data.start.name.replace("GPSA suite", "Graduate and Professional Student Association, GPSA, suite");
const buildingName = b => ({"MTF": "Medical Teaching Facility", "MET": "Medical Education and Telemedicine Building", "Gildred LAS Building": "Gildred Latin American Studies Building"}[b] || b);
const meetingOver = () => metDone || stops.some(s => s.afternoon && s.offices.some(o => done.has(key(s, o))));

function nextUp() {
  const open = stops.filter(s => !isDone(s) && !skipped.includes(s.n));
  const first = open[0];
  if (!meetingOver() && (!first || first.afternoon)) return breakStop;
  return first || stops.find(s => s.n === skipped.find(n => !isDone(stops[n - 1]))) || null;
}

function officeRow(s, o) {
  const warn = HEADS_UP[o.unit] ? HEADS_UP[o.unit](s.arrive) : NO_COUNT[o.unit];
  return `<li><label class="office">
    <input type="checkbox" data-key="${esc(key(s, o))}" ${done.has(key(s, o)) ? "checked" : ""}>
    <span class="who"><span class="room">${esc(roomName(o))}</span><span class="unit">${esc(unitName(o))}</span></span>
    <span class="chip" aria-label="${o.cards[size]} cards">${o.cards[size]}</span>
  </label>${warn && !done.has(key(s, o)) ? `<p class="warn">${esc(warn)}</p>` : ""}</li>`;
}

const stopNote = s => s.note ? `<p class="lunch">${esc(s.note.replace("GPS cards", "School of Global Policy and Strategy cards"))}</p>` : "";

function details(s) {
  return `<details data-info="${s.n}"><summary>Hours and room notes</summary><div class="info">${s.offices.map(o =>
    `<h4>${esc(unitName(o))}</h4><p>${esc(o.hours ? "Hours: " + plain(o.hours) : "Hours not published.")}</p><p>${esc(plain(o.note))}</p>`).join("")}</div></details>`;
}

function renderNext() {
  const s = nextUp(), box = $("#next");
  if (!s) {
    box.innerHTML = `<div class="hero"><h1>All stops delivered</h1><p>Ride back to ${esc(startName())}.</p>
      <div class="actions"><a class="btn go" href="${mapsTo(data.start)}" target="_blank" rel="noopener">Directions back</a></div></div>`;
    return;
  }
  if (s.type === "break") {
    box.innerHTML = `<div class="hero meeting"><p class="hero-when">Next: ${esc(s.when)}</p>
      <h1>${esc(s.name)}</h1><p class="hero-where">${esc(s.building)}</p>
      <div class="actions"><a class="btn go" href="${esc(mapsFor(s))}" target="_blank" rel="noopener">Directions</a>
      <button type="button" class="btn" data-met>${esc(s.button || "Lunch and GO GPS done, resume route")}</button></div></div>`;
    return;
  }
  const left = s.offices.filter(o => !done.has(key(s, o))).reduce((a, o) => a + o.cards[size], 0);
  const was = box.querySelector("details")?.open && box.querySelector("details").dataset.info == s.n;
  box.innerHTML = `<div class="hero">
    <div class="hero-head"><div>
      <p class="hero-when">Next: stop ${s.n} of ${stops.length}, ${esc(when(s))}</p>
      <h1>${esc(stopName(s))}</h1>
      <p class="hero-where">${s.offices.length === 1 ? "1 office" : s.offices.length + " offices"}. ${s.ride_m} meter ${walks(s) ? "walk" : "ride"}.</p>
    </div><div class="redcard"><span>Drop</span><b>${left}</b><span>cards</span></div></div>
    ${stopNote(s)}
    <ul class="offices">${s.offices.map(o => officeRow(s, o)).join("")}</ul>
    ${details(s)}
    <div class="actions"><a class="btn go" href="${esc(s.gmaps)}" target="_blank" rel="noopener">Directions</a>
      <div class="pair"><button type="button" class="btn" data-all="${s.n}">Done, all ${s.offices.length > 1 ? "offices" : "delivered"}</button>
      <button type="button" class="btn" data-skip="${s.n}">Skip</button></div></div>
  </div>`;
  if (was) box.querySelector("details").open = true;
}

function renderList() {
  const open = new Set([...document.querySelectorAll("#list details[open]")].map(d => d.dataset.info));
  const nxt = nextUp();
  $("#list").innerHTML = data.stops.map(s => {
    if (s.type === "break") return `<li class="break"><h3>${esc(s.when)}: ${esc(s.name)}</h3>
      <p>${esc(s.building)}. ${esc(s.note)}</p>
      <a class="btn" href="${esc(mapsFor(s))}" target="_blank" rel="noopener">Directions</a>
      <label><input type="checkbox" data-metbox ${meetingOver() ? "checked" : ""}>${esc(s.check || "Lunch and GO GPS done")}</label></li>`;
    const d = isDone(s);
    return `<li class="stop${d ? " done" : ""}${s === nxt ? " is-next" : ""}" id="stop-${s.n}">
      <div class="stop-head"><span class="num">${s.n}</span>
        <div class="stop-title"><h3>${esc(stopName(s))}</h3>
          <p class="meta"><b>${esc(timed(s) ? s.arrive : "During lunch")}</b>${d ? '<span class="tag">Done</span>' : skipped.includes(s.n) ? '<span class="tag">Skipped</span>' : ""}</p></div>
        <div class="stop-total"><span class="chip">${cardsAt(s)}</span><small>cards</small></div></div>
      ${stopNote(s)}
      <ul class="offices">${s.offices.map(o => officeRow(s, o)).join("")}</ul>
      ${details(s)}
      <a class="btn" href="${esc(s.gmaps)}" target="_blank" rel="noopener">Directions</a></li>`;
  }).join("");
  $("#extra-note").textContent = String(data.summary.overflow_note || "").replace(/\s*These offices received.*$/, "");
  $("#extra").innerHTML = extra.map(o => `<li class="stop"><p class="meta"><b>${esc(buildingName(o.building))}</b></p>
      <ul class="offices"><li><label class="office">
        <input type="checkbox" data-key="${esc(xkey(o))}" ${done.has(xkey(o)) ? "checked" : ""}>
        <span class="who"><span class="room">${esc(roomName(o))}</span><span class="unit">${esc(unitName(o))}</span></span>
        <span class="chip" aria-label="${o.cards[size]} cards">${o.cards[size]}</span></label></li></ul>
      <a class="btn" href="${mapsTo(o)}" target="_blank" rel="noopener">Directions</a></li>`).join("");
  open.forEach(n => { const el = $(`#list details[data-info="${n}"]`); if (el) el.open = true; });
  const d1 = data.summary.day1 || [];
  $("#day1-wrap").hidden = !d1.length;
  $("#extra-wrap").hidden = !extra.length;
  if (d1.length) {
    $("#day1-note").textContent = `${data.summary.day1_date}: ${d1.reduce((a, o) => a + o.cards[size], 0)} cards to ${d1.length} offices.`;
    $("#day1").innerHTML = d1.map(o => `<li class="d1"><span class="who"><span class="room">${esc(buildingName(o.building))}, ${esc(roomName(o))}</span><span class="unit">${esc(unitName(o))}</span></span><span class="chip">${o.cards[size]}</span></li>`).join("");
  }
}

function renderBag() {
  const dropped = stops.reduce((a, s) => a + s.offices.reduce((b, o) => b + (done.has(key(s, o)) ? o.cards[size] : 0), 0), 0) + extra.reduce((a, o) => a + (done.has(xkey(o)) ? o.cards[size] : 0), 0);
  const n = stops.filter(isDone).length;
  const day1 = (data.summary.day1 || []).reduce((a, o) => a + o.cards[size], 0);
  $("#bag-left").textContent = size - day1 - dropped;
  $("#bag-stops").textContent = `${n} of ${stops.length}`;
  const p = $("#progress");
  p.setAttribute("aria-valuemax", stops.length); p.setAttribute("aria-valuenow", n);
  p.firstElementChild.style.width = (n / stops.length * 100) + "%";
  const planned = stops.reduce((a, s) => a + cardsAt(s), 0);
  const later = extra.reduce((a, o) => a + o.cards[size], 0);
  $("#reserve").textContent = `${day1 ? `${day1} cards went out Monday. ` : ""}${planned} cards for ${data.summary.n_offices} offices on the route, ${extra.length ? `${later} for ${extra.length} offices that did not fit, ` : ""}${data.summary.reserve[size]} in reserve.`;
}

/* ---------- Stats ---------- */
const hrs = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
const minutes = t => { const m = t.match(/(\d+):(\d+)\s*([ap])/); return (m[1] % 12 + (m[3] === "p" ? 12 : 0)) * 60 + +m[2]; };

function renderStats() {
  const m = data.summary, total = minutes(m.finish) - minutes(m.start), meet = m.replanned ? 0 : 120, lunch = Math.max(0, total - m.ride_min - m.inside_min - meet), last = stops[stops.length - 1], buffer = 16 * 60 + 30 - (m.replanned === "day2" && last ? minutes(last.arrive) + last.inside_min : minutes(m.finish));
  const all = [...stops.flatMap(s => s.offices), ...extra.map(o => ({...o, grad: OVERFLOW_GRAD[o.unit] ?? o.grad ?? 0}))];
  const planned = all.reduce((a, o) => a + o.cards[size], 0);
  const rows = all.map(o => ({o, g: o.grad / m.grad_total * 100, c: o.cards[size] / planned * 100}))
    .sort((a, b) => b.c - a.c || b.g - a.g);
  const max = Math.max(...rows.flatMap(r => [r.g, r.c]));
  const bar = (v, color, text) => `<div class="bar"><span class="track"><i style="width:${v / max * 100}%;background:var(${color})"></i></span><em>${text}</em></div>`;
  const SOURCE_NAMES = [
    "UC San Diego Institutional Research: third-week census reports",
    "Official third-week dashboard: graduate students",
    "Official third-week dashboard: undergraduates by major",
    "Graduate and Professional Student Association (GPSA)"
  ];
  $("#view-stats").innerHTML = `
    <h2 class="page">${m.replanned === "day2" ? `Done by about ${esc(m.finish)}` : m.replanned ? `Monday done about ${esc(m.finish)}. Tuesday done about ${esc(m.tue_finish)}` : `Done by about ${esc(m.finish)}`}</h2>
    <p class="warn">${m.replanned === "day2" ? `${hrs(buffer)} of buffer before offices close at 4:30 p.m. Electrical and Computer Engineering wants its cards by 3:30 p.m.` : m.replanned ? "Physics must get its cards before 4:30 p.m. Monday. Skip Applied Physics and Mathematics if it is past 4:25 p.m." : `${hrs(buffer)} of buffer before offices close at 4:30 p.m. Leave Robinson by 2:00 p.m.`}</p>
    <div class="timeline" role="img" aria-label="Of ${hrs(total)}: riding ${m.ride_min} minutes, inside buildings ${m.inside_min} minutes, lunch and GO GPS ${meet} minutes, slack ${lunch} minutes">
      <i class="k-ride" style="flex:${m.ride_min}"></i><i class="k-in" style="flex:${m.inside_min}"></i><i class="k-meet" style="flex:${meet}"></i><i class="k-lunch" style="flex:${lunch}"></i></div>
    <table class="times">
      <tr><th><span class="swatch k-ride"></span>Riding, ${m.ride_km} kilometers</th><td>${hrs(m.ride_min)}</td></tr>
      <tr><th><span class="swatch k-in"></span>Walking inside buildings</th><td>${hrs(m.inside_min)}</td></tr>
      <tr><th><span class="swatch k-meet"></span>Finals Week Lunch and GO GPS meeting</th><td>${hrs(meet)}</td></tr>
      <tr><th><span class="swatch k-lunch"></span>Slack (waiting before lunch)</th><td>${hrs(lunch)}</td></tr>
      <tr><th>Total, from ${esc(m.start)}</th><td>${hrs(total)}</td></tr>
      <tr><th>Finish, including the ride back</th><td>${esc(m.finish)}</td></tr>
      <tr><th>Buffer before 4:30 p.m. (last office)</th><td>${hrs(buffer)}</td></tr>
    </table>

    <h2 class="sec">Share by department</h2>
    <p>Graduate headcount compared with the cards each office gets from a ${size}-card stack.</p>
    <div class="legend"><span><span class="swatch k-in"></span>Share of graduate students</span><span><span class="swatch k-ride"></span>Share of cards</span></div>
    <ul>${rows.map(r => `<li class="dept"><p class="dept-name">${esc(unitName(r.o))}</p>
      ${bar(r.g, "--bar-grad", `${r.g.toFixed(1)}% (${r.o.grad})`)}
      ${bar(r.c, "--bar-card", `${r.c.toFixed(1)}% (${r.o.cards[size]})`)}</li>`).join("")}</ul>

    <h2 class="sec">How the counts work</h2>
    <div class="prose">
      <p>Every office gets at least 3 cards. The rest are split by a blended weight: 50% is the department's share of graduate headcount (Fall 2026 third-week census, General Campus plus Health Sciences programs, ${m.grad_total.toLocaleString("en-US")} students). The other 50% is its share of undergraduate primary-major headcount (${m.ugrad_total.toLocaleString("en-US")} students), used as a stand-in for Teaching Assistant (TA) demand.</p>
      <p>10% of the stack is held in reserve. No public per-department TA counts exist.</p>
      <p>Urban Studies and Planning shows zero in both counts because its headcount was not captured. Its 3 cards are the minimum, not a real estimate.</p>
      <h2 class="sec">Sources</h2>
      <ul>${m.sources.map((u, i) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(SOURCE_NAMES[i] || u)}</a></li>`).join("")}</ul>
      <h2 class="sec">Not on this route</h2>
      ${extra.length ? `<p>${extra.length} offices did not fit today: ${extra.map(o => esc(unitName(o))).join(", ")}. Their cards stay allocated, and they are listed under the route.</p>` : "<p>Every central-campus office is on today's route. Scripps Institution of Oceanography is a separate day.</p>"}
      <p>Optional add-on stops, if you have time and cards:</p>
      <ul>${m.optional.map(o => `<li><strong>${esc(plain(o.name))}</strong><br>${esc(o.where)}<br><a href="mailto:${esc(o.email)}">${esc(o.email)}</a></li>`).join("")}</ul>
      <p>Scripps Institution of Oceanography is a separate day.</p>
    </div>`;
}

/* ---------- Contacts ---------- */
function blastList() {
  const seen = new Map();
  stops.forEach(s => s.offices.forEach(o => (o.blast || []).forEach(e => seen.has(e.toLowerCase()) || seen.set(e.toLowerCase(), e))));
  return [...seen.values()];
}
function renderContacts() {
  const list = blastList();
  $("#view-contacts").innerHTML = `
    <h2 class="page">Office contacts</h2>
    <button type="button" class="btn go" id="copy" style="width:100%">Copy all blast emails</button>
    <p class="reserve" id="copy-status" role="status">${list.length} addresses, separated by commas.</p>
    <textarea class="copy-box" id="copy-box" readonly hidden aria-label="Blast email addresses">${esc(list.join(", "))}</textarea>
    ${stops.map(s => s.offices.map(o => `<div class="contact"><h3>${s.n}. ${esc(unitName(o))}</h3>
      ${o.emails.map(e => `<a href="mailto:${esc(e)}">${esc(e)}</a>`).join("")}</div>`).join("")).join("")}
    <h2 class="sec">Not on today's route</h2>
    ${extra.map(o => `<div class="contact"><h3>${esc(unitName(o))}</h3>${o.emails.map(e => `<a href="mailto:${esc(e)}">${esc(e)}</a>`).join("")}</div>`).join("")}`;
  $("#copy").onclick = async () => {
    const box = $("#copy-box"), status = $("#copy-status");
    try { await navigator.clipboard.writeText(box.value); status.textContent = `Copied ${list.length} addresses.`; }
    catch { box.hidden = false; box.select(); status.textContent = "Copy did not work. The addresses are selected below; copy them from there."; }
  };
}

/* ---------- Map ---------- */
let map, markers, meMarker, meRing, watching = null, bounds, follow = true, keyText = "";
const pin = (cls, label, d = 30) => L.divIcon({className: "", html: `<div class="pin ${cls}" style="width:${d}px;height:${d}px">${label}</div>`, iconSize: [d, d], iconAnchor: [d / 2, d / 2]});

function drawMarkers() {
  if (!map) return;
  markers.clearLayers();
  const nxt = nextUp();
  L.marker([data.start.lat, data.start.lon], {icon: pin("start", "S", 28), title: "Start and finish"})
    .bindPopup(`<b>Start and finish</b><br>${esc(startName())}<br><a href="${mapsTo(data.start)}" target="_blank" rel="noopener">Directions</a>`).addTo(markers);
  data.stops.forEach(s => {
    const brk = s.type === "break", d = !brk && isDone(s), is = s === nxt;
    const icon = brk ? pin("meet", "M", is ? 40 : 32) : pin(d ? "done" : is ? "next" : "", s.n, is ? 42 : 30);
    const body = brk ? `<b>${esc(s.when)}: ${esc(s.name)}</b><br>${esc(s.building)}`
      : `<b>${s.n}. ${esc(stopName(s))}</b><br>${esc(timed(s) ? s.arrive : "During lunch")}, drop ${cardsAt(s)} cards`;
    L.marker([s.lat, s.lon], {icon, zIndexOffset: is ? 1000 : brk ? 500 : d ? -100 : 0})
      .bindPopup(`${body}<br><a href="${esc(mapsFor(s))}" target="_blank" rel="noopener">Directions</a>`).addTo(markers);
  });
  extra.forEach(o => L.marker([o.lat, o.lon], {icon: pin(done.has(xkey(o)) ? "done" : "extra", "+", 24), zIndexOffset: -200})
    .bindPopup(`<b>Not on route: ${esc(unitName(o))}</b><br>${o.cards[size]} cards<br><a href="${mapsTo(o)}" target="_blank" rel="noopener">Directions</a>`).addTo(markers));
}
function showMap() {
  if (!window.L) { $("#map-key").textContent = "The map did not load. Connect to the internet once and reopen. The Directions buttons on the Route tab still work."; return; }
  if (!map) {
    map = L.map("map", {zoomControl: true});
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {maxZoom: 19, crossOrigin: true,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map);
    const line = [data.start, ...data.stops].map(p => [p.lat, p.lon]);
    const segs = data.stops.filter(s => s.path).map(s => ({pts: s.path, pm: !!s.afternoon}));
    if (segs.length) {
      const draw = (pts, color) => { L.polyline(pts, {color: "#000", weight: 8, opacity: .55}).addTo(map); L.polyline(pts, {color, weight: 5, opacity: .95}).addTo(map); };
      draw(segs.filter(g => !g.pm).map(g => g.pts), "#f5b700");
      draw(segs.filter(g => g.pm).map(g => g.pts), "#e0243a");
      if (data.summary.return_path) L.polyline(data.summary.return_path, {color: "#8a8a8a", weight: 3, dashArray: "6 8", opacity: .9}).addTo(map);
    } else {
      L.polyline(line, {color: "#000", weight: 4, opacity: .8}).addTo(map);
      L.polyline([line[line.length - 1], line[0]], {color: "#000", weight: 3, dashArray: "6 8", opacity: .7}).addTo(map);
    }
    markers = L.layerGroup().addTo(map);
    bounds = L.latLngBounds(line).pad(.04);
    map.fitBounds(bounds);
    keyText = $("#map-key").textContent;
    map.on("dragstart", () => { if (watching !== null) { follow = false; $("#locate").textContent = "Follow me"; } });
    map.on("locationerror", () => $("#map-key").textContent = "Location is unavailable. Allow location access for this site in your phone settings.");
  }
  map.invalidateSize();
  drawMarkers();
  if (watching === null && navigator.geolocation) locate();
}
/* Google Maps multi-stop links. Google allows about 9 stops per link, so long halves split into legs. */
const ll = p => `${p.lat},${p.lon}`;
function gmLink(points, fromHere) {
  const pts = points.slice(), dest = pts.pop();
  const origin = fromHere ? "" : `&origin=${ll(pts.shift())}`;
  const wp = pts.length ? `&waypoints=${encodeURIComponent(pts.map(ll).join("|"))}` : "";
  return `https://www.google.com/maps/dir/?api=1${origin}&destination=${ll(dest)}${wp}&travelmode=bicycling`;
}
function chunks(points, size = 10) {
  const out = [];
  for (let i = 0; i < points.length - 1; i += size - 1) out.push(points.slice(i, i + size));
  return out;
}
function renderGM() {
  const el = $("#gm");
  if (!el || !data) return;
  const rideStops = stops.filter(s => !s.lunch_side);
  const lunch = stops.find(s => s.lunch);
  const am = [data.start, ...rideStops.filter(s => !s.afternoon), breakStop || data.start];
  const pm = rideStops.filter(s => s.afternoon);
  const legs = [...chunks(am).map((c, i) => [`${data.summary.replanned ? "Monday" : "Morning"} ${i + 1}`, c]), ...(lunch ? [["Meeting to lunch", [breakStop, lunch]]] : []), ...chunks(pm).map((c, i) => [`${data.summary.replanned ? "Tuesday" : "Afternoon"} ${i + 1}`, c])];
  // live path: from where you are through the next open stops in this half of the day
  const nx = nextUp();
  let live = [];
  if (nx === breakStop) live = [...rideStops.filter(s => !s.afternoon && !isDone(s) && !skipped.includes(s.n)), breakStop];
  else if (nx) live = rideStops.filter(s => s.afternoon === nx.afternoon && !isDone(s) && !skipped.includes(s.n) && s.n >= nx.n);
  live = live.slice(0, 9);
  el.innerHTML = (live.length ? `<a class="btn go" href="${esc(gmLink(live, true))}" target="_blank" rel="noopener">Google Maps: next ${live.length} stop${live.length > 1 ? "s" : ""}</a>
    <p>Starts from where you are and skips stops you checked off. Tap again after a few stops to refresh it.</p>` : "") +
    `<div class="legs">${legs.map(([name, pts]) => `<a class="btn" href="${esc(gmLink(pts, false))}" target="_blank" rel="noopener">${name}</a>`).join("")}</div>`;
}
function distM(a, b) {
  const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r), y = (b[0] - a[0]) * r;
  return Math.round(Math.hypot(x, y) * 6371000);
}
function locate() {
  if (!map) return;
  const fail = () => $("#map-key").textContent = "Location is unavailable. Allow location access for this site in your phone settings.";
  if (!navigator.geolocation) return fail();
  follow = true;
  if (meMarker) { map.setView(meMarker.getLatLng(), Math.max(map.getZoom(), 17)); $("#locate").textContent = "Following you"; }
  if (watching !== null) return;
  let first = true;
  $("#locate").textContent = "Finding you";
  watching = navigator.geolocation.watchPosition(({coords}) => {
    const ll = [coords.latitude, coords.longitude];
    if (!meMarker) {
      meRing = L.circle(ll, {radius: coords.accuracy, color: "#1550c4", weight: 1, fillOpacity: .12}).addTo(map);
      meMarker = L.circleMarker(ll, {radius: 9, color: "#fff", weight: 3, fillColor: "#1550c4", fillOpacity: 1}).addTo(map);
    } else { meMarker.setLatLng(ll); meRing.setLatLng(ll).setRadius(coords.accuracy); }
    if (first) { map.setView(ll, 17); first = false; }
    else if (follow) map.panTo(ll, {animate: true});
    if (follow) $("#locate").textContent = "Following you";
    const nx = nextUp();
    if (nx) $("#map-key").textContent = `Next: ${nx.n ? `stop ${nx.n}, ${stopName(nx)}` : `${nx.name}, ${nx.building}`}, about ${distM(ll, [nx.lat, nx.lon])} m away. Drag the map to look around; tap the button to follow again.`;
    else $("#map-key").textContent = keyText;
  }, () => { navigator.geolocation.clearWatch(watching); watching = null; $("#locate").textContent = "Show my location"; fail(); },
  {enableHighAccuracy: true, maximumAge: 5000, timeout: 15000});
}

/* ---------- Wiring ---------- */
function save() { store.set("done", [...done]); store.set("skipped", skipped); store.set("met", metDone); }
function update() { save(); renderBag(); renderNext(); renderList(); renderGM(); if (current === "map") drawMarkers(); }
const scrollTop = () => window.scrollTo(0, 0);

let current = "route";
function route() {
  const want = location.hash.slice(1);
  current = ["route", "map", "stats", "contacts"].includes(want) ? want : "route";
  document.querySelectorAll(".view").forEach(v => v.hidden = v.id !== "view-" + current);
  document.querySelectorAll("nav a").forEach(a => a.hash === "#" + current ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  scrollTop();
  if (!data) return;
  if (current === "map") showMap();
  if (current === "stats") renderStats();
}

document.addEventListener("change", e => {
  const t = e.target;
  if (t.name === "stack") { size = t.value; store.set("size", size); update(); }
  else if (t.dataset.key) {
    const inHero = !!t.closest("#next"), before = nextUp();
    t.checked ? done.add(t.dataset.key) : done.delete(t.dataset.key);
    const y = t.closest("li").getBoundingClientRect().top;
    update();
    if (inHero) { if (nextUp() !== before) scrollTop(); }
    else { // keep the tapped row under the thumb while the card above changes height
      const el = $(`main input[data-key="${CSS.escape(t.dataset.key)}"]`);
      if (el) window.scrollBy(0, el.closest("li").getBoundingClientRect().top - y);
    }
  }
  else if ("metbox" in t.dataset) {
    metDone = t.checked;
    if (!t.checked) stops.filter(s => s.afternoon).forEach(s => s.offices.forEach(o => done.delete(key(s, o))));
    update();
  }
});
document.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.all) { const s = stops[b.dataset.all - 1]; s.offices.forEach(o => done.add(key(s, o))); skipped = skipped.filter(n => n !== s.n); update(); scrollTop(); }
  else if (b.dataset.skip) { const n = +b.dataset.skip; skipped = [...skipped.filter(x => x !== n), n]; update(); scrollTop(); }
  else if ("met" in b.dataset) { metDone = true; update(); scrollTop(); }
  else if (b.id === "reset" && confirm("Clear every checkmark and skipped stop?")) { done.clear(); skipped = []; metDone = false; update(); scrollTop(); }
  else if (b.id === "locate") locate();
  else if (b.id === "fit" && map) map.fitBounds(bounds);
});
addEventListener("hashchange", route);

route();
fetch("route.json").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(json => {
  data = json;
  let n = 0, afternoon = false;
  data.stops.forEach(s => { if (s.type === "break") { breakStop = s; afternoon = true; } else { s.n = ++n; s.afternoon = afternoon; } });
  stops = data.stops.filter(s => s.type === "stop");
  extra = data.summary.overflow || [];
  $(`input[name=stack][value="${size}"]`).checked = true;
  update(); renderContacts(); route();
}).catch(() => $("#next").innerHTML = '<p class="warn">The route did not load. Check your connection and reload the page.</p>');

if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
})();
