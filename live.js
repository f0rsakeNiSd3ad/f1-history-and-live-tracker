/* ==========================================================================
   GRIDLINE — Live Timing (OpenF1)
   Real-time positions, gaps, lap times and car placement around a track
   silhouette generated from the leader's telemetry. No frameworks.

   Free tier: replays completed sessions (2023+). Live streaming during a
   race weekend requires an OpenF1 sponsorship key. Fails soft, always.
   ========================================================================== */
(function () {
  "use strict";

  var API = "https://api.openf1.org/v1";
  var POLL_MS = 8000;            /* leaderboard cycle (rate-limit safe) */
  var LAPS_MS = 30000;           /* recent-lap refresh */
  var MAP_MS = 120000;           /* rebuild track outline */
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- element refs ---------- */
  function el(id) { return document.getElementById(id); }
  var els = {
    status: el("liveStatusText"), dot: el("liveDot"),
    circuit: el("liveCircuit"), circuitHead: el("liveCircuitHead"),
    session: el("liveSession"), clock: el("liveClock"),
    lapCount: el("liveLapCount"), hint: el("liveHint"),
    rows: el("liveRows"), refresh: el("liveRefresh"),
    track: el("liveTrack"), glow: el("liveTrackGlow"), outline: el("liveTrackOutline"),
    startLine: el("liveStartLine"), cars: el("liveCars"),
    lapsCard: el("liveLapsCard"), lapsTitle: el("liveLapsTitle"),
    laps: el("liveLaps"), lapsClose: el("liveLapsClose")
  };
  var NS = "http://www.w3.org/2000/svg";

  /* ---------- state ---------- */
  var state = {
    session: null, mode: "offline",
    drivers: {}, positions: {}, intervals: {},
    lastLaps: {}, fastest: null,
    track: [], carPos: {}, selected: null,
    clockTimer: null, liveTimer: null, lapsTimer: null, mapTimer: null
  };

  /* ---------- helpers ---------- */
  function get(path, params) {
    var q = [];
    Object.keys(params || {}).forEach(function (k) {
      var v = params[k];
      var arr = Array.isArray(v) ? v : [v];
      arr.forEach(function (x) {
        var m = /^(<=|>=|<|>)([\s\S]*)$/.exec(String(x));
        if (m) q.push(k + m[1] + encodeURIComponent(m[2]));
        else q.push(k + "=" + encodeURIComponent(x));
      });
    });
    var ctrl = new AbortController();
    var t = setTimeout(function () { ctrl.abort(); }, 20000);
    return fetch(API + path + (q.length ? "?" + q.join("&") : ""), { signal: ctrl.signal })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (d) { clearTimeout(t); return d; })
      .catch(function (e) { clearTimeout(t); throw e; });
  }
  function iso(ms) { return new Date(ms).toISOString(); }
  function colour(c) { return c ? (c.charAt(0) === "#" ? c : "#" + c) : "#888"; }
  function noop() {}
  function fmtLap(sec) {
    if (sec == null || isNaN(sec)) return "--";
    var m = Math.floor(sec / 60), s = sec - m * 60;
    return m + ":" + (s < 10 ? "0" : "") + s.toFixed(3);
  }
  function fmtClock(ms) {
    var d = new Date(ms);
    var h = d.getUTCHours(), m = d.getUTCMinutes(), s = d.getUTCSeconds();
    return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }
  function latestBy(arr, keyFn, dateFn) {
    var map = {};
    arr.forEach(function (item) {
      var k = keyFn(item);
      if (!map[k] || new Date(dateFn(item)) > new Date(dateFn(map[k]))) map[k] = item;
    });
    return map;
  }
  function setStatus(klass, text) {
    els.dot.className = "live__dot live__dot--" + klass;
    els.status.textContent = text;
  }

  /* ---------- session detection ---------- */
  function fetchSessionList() {
    return get("/sessions", { year: 2026 }).catch(function () { return []; })
      .then(function (list) {
        if (!list.length) return get("/sessions", { year: 2025 }).catch(function () { return []; });
        return list;
      });
  }

  function pickSession(list) {
    var now = Date.now();
    var races = list.filter(function (s) {
      return s.session_type === "Race" || s.session_name === "Race";
    });
    var live = races.find(function (s) {
      return new Date(s.date_start).getTime() < now && new Date(s.date_end).getTime() > now;
    });
    if (live) return { session: live, mode: "live" };
    var past = races.filter(function (s) { return new Date(s.date_end).getTime() < now; })
      .sort(function (a, b) { return new Date(b.date_start) - new Date(a.date_start); });
    if (past.length) return { session: past[0], mode: "replay" };
    var future = races.filter(function (s) { return new Date(s.date_start).getTime() > now; })
      .sort(function (a, b) { return new Date(a.date_start) - new Date(b.date_start); });
    if (future.length) return { session: future[0], mode: "upcoming" };
    return null;
  }

  /* ---------- boot ---------- */
  function init() {
    bind();
    fetchSessionList()
      .then(function (list) {
        var picked = pickSession(list);
        if (!picked) { setStatus("off", "No race session found"); return; }
        state.session = picked.session;
        state.mode = picked.mode;
        var circ = picked.session.circuit_short_name || picked.session.circuit_key || "Unknown";
        els.circuit.textContent = circ;
        els.circuitHead.textContent = circ;
        els.session.textContent = picked.session.session_name + " · " + picked.session.year;
        startClock();
        return loadDrivers().then(function () {
          if (picked.mode === "live") return startLive();
          if (picked.mode === "replay") return startReplay();
          if (picked.mode === "upcoming") return startUpcoming();
        });
      })
      .catch(function (err) {
        setStatus("err", "API unreachable");
        els.hint.textContent = "Could not reach OpenF1. Check your connection.";
        console.warn("[gridline] live timing:", err);
      });
  }

  function loadDrivers() {
    return get("/drivers", { session_key: state.session.session_key })
      .then(function (ds) {
        state.drivers = {};
        ds.forEach(function (d) { state.drivers[d.driver_number] = d; });
      })
      .catch(function () { state.drivers = {}; });
  }

  /* ---------- clock + map ---------- */
  function startClock() {
    var s = state.session;
    var start = new Date(s.date_start).getTime();
    var end = new Date(s.date_end).getTime();
    clearInterval(state.clockTimer);
    state.clockTimer = setInterval(function () {
      if (!els.clock) return;
      var now = Date.now();
      if (now < start) els.clock.textContent = "T-" + Math.max(0, Math.ceil((start - now) / 60000)) + "m";
      else if (now < end) els.clock.textContent = fmtClock(now - start);
      else els.clock.textContent = "Finished";
    }, 1000);
  }

  function buildTrack(leader, lapStartMs, lapDurMs) {
    return get("/location", {
      session_key: state.session.session_key,
      driver_number: leader,
      date: [">" + iso(lapStartMs), "<" + iso(lapStartMs + lapDurMs + 3000)]
    }).then(function (list) {
      if (!list || list.length < 12) throw new Error("not enough samples");
      list.sort(function (a, b) { return new Date(a.date) - new Date(b.date); });
      var step = Math.ceil(list.length / 140);
      var pts = [];
      for (var i = 0; i < list.length; i += step) pts.push(list[i]);
      if (pts[pts.length - 1] !== list[list.length - 1]) pts.push(list[list.length - 1]);
      var total = 0, segs = [];
      for (i = 1; i < pts.length; i++) {
        var d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
        segs.push({ cum: total, d: d });
        total += d;
      }
      var xs = pts.map(function (p) { return p.x; });
      var ys = pts.map(function (p) { return p.y; });
      var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
      var minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
      var w = maxX - minX, h = maxY - minY;
      var scale = Math.min(820 / (w || 1), 460 / (h || 1));
      var offX = (1000 - w * scale) / 2 - minX * scale;
      var offY = (600 - h * scale) / 2 - minY * scale;
      state.track = pts.map(function (p, idx) {
        return {
          x: p.x * scale + offX,
          y: p.y * scale + offY,
          s: idx > 0 ? segs[idx - 1].cum / total : 0
        };
      });
      drawOutline();
    });
  }

  function drawOutline() {
    var d = "M" + state.track.map(function (p, i) {
      return (i ? "L" : "") + p.x.toFixed(1) + " " + p.y.toFixed(1);
    }).join(" ");
    els.outline.setAttribute("d", d);
    els.glow.setAttribute("d", d);
    var start = state.track[0];
    els.startLine.setAttribute("x1", start.x); els.startLine.setAttribute("y1", start.y);
    els.startLine.setAttribute("x2", start.x); els.startLine.setAttribute("y2", start.y);
  }

  /* ---------- geometry: nearest point on track path ---------- */
  function progressOf(x, y) {
    if (!state.track || state.track.length < 2) return null;
    var best = { d: Infinity, s: 0 };
    for (var i = 1; i < state.track.length; i++) {
      var a = state.track[i - 1], b = state.track[i];
      var dx = b.x - a.x, dy = b.y - a.y;
      var len2 = dx * dx + dy * dy || 1;
      var t = ((x - a.x) * dx + (y - a.y) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      var px = a.x + t * dx, py = a.y + t * dy;
      var d = Math.hypot(x - px, y - py);
      if (d < best.d) best = { d: d, s: a.s + t * (b.s - a.s) };
    }
    return best;
  }
  function pathPoint(s) {
    s = ((s % 1) + 1) % 1;
    var t = state.track;
    for (var i = 1; i < t.length; i++) {
      if (t[i].s >= s) {
        var seg = t[i].s - t[i - 1].s;
        var f = seg ? (s - t[i - 1].s) / seg : 0;
        return { x: t[i - 1].x + (t[i].x - t[i - 1].x) * f, y: t[i - 1].y + (t[i].y - t[i - 1].y) * f };
      }
    }
    return t[t.length - 1];
  }

  /* ---------- live polling ---------- */
  function startLive() {
    setStatus("live", "Live · streaming");
    els.hint.textContent = "Streaming live telemetry…";
    pollPositions(); pollIntervals(); pollLaps();
    setTimeout(pollLocation, 500);
    setTimeout(buildTrackFromLeader, 1000);
    state.liveTimer = setInterval(function () {
      pollPositions(); pollIntervals(); pollLocation();
    }, POLL_MS);
    state.lapsTimer = setInterval(pollLaps, LAPS_MS);
    state.mapTimer = setInterval(buildTrackFromLeader, MAP_MS);
  }

  function pollPositions() {
    if (!state.session) return;
    get("/position", { session_key: state.session.session_key, date: ">" + iso(Date.now() - 90000) })
      .then(function (list) {
        var latest = latestBy(list, function (p) { return p.driver_number; }, function (p) { return p.date; });
        Object.keys(latest).forEach(function (k) { state.positions[k] = latest[k].position; });
        renderBoard();
      }).catch(noop);
  }
  function pollIntervals() {
    if (!state.session) return;
    get("/intervals", { session_key: state.session.session_key, date: ">" + iso(Date.now() - 90000) })
      .then(function (list) {
        var latest = latestBy(list, function (p) { return p.driver_number; }, function (p) { return p.date; });
        Object.keys(latest).forEach(function (k) {
          state.intervals[k] = { gap: latest[k].gap_to_leader, interval: latest[k].interval };
        });
        renderBoard();
      }).catch(noop);
  }
  function pollLaps() {
    if (!state.session) return;
    get("/laps", { session_key: state.session.session_key, date_start: ">" + iso(Date.now() - 600000) })
      .then(applyLaps).catch(noop);
  }
  function applyLaps(list) {
    var best = {};
    list.forEach(function (l) {
      if (l.lap_duration == null || l.is_pit_out_lap) return;
      var cur = best[l.driver_number];
      if (!cur || l.lap_number > cur.lap_number) best[l.driver_number] = l;
    });
    state.lastLaps = {};
    var fast = null;
    Object.keys(best).forEach(function (k) {
      state.lastLaps[k] = { lap: best[k].lap_number, time: best[k].lap_duration };
      if (!fast || best[k].lap_duration < fast.time) fast = { driver: k, time: best[k].lap_duration, lap: best[k].lap_number };
    });
    state.fastest = fast;
    renderBoard();
  }

  function pollLocation() {
    if (!state.session || !state.track.length) return;
    get("/location", { session_key: state.session.session_key, date: ">" + iso(Date.now() - 25000) })
      .then(function (list) {
        var latest = latestBy(list, function (p) { return p.driver_number; }, function (p) { return p.date; });
        var any = false;
        Object.keys(latest).forEach(function (num) {
          var s = progressOf(latest[num].x, latest[num].y);
          if (s) { state.carPos[num] = s; any = true; }
        });
        if (any) { els.hint.textContent = "Live · " + Object.keys(state.carPos).length + " cars tracked"; renderCars(); }
      }).catch(noop);
  }

  function buildTrackFromLeader() {
    var leader = leaderNum();
    if (!leader) return Promise.resolve();
    state.leader = leader;
    return get("/laps", { session_key: state.session.session_key, driver_number: leader })
      .then(function (laps) {
        var done = laps.filter(function (l) { return l.lap_duration != null && !l.is_pit_out_lap; })
          .sort(function (a, b) { return b.lap_number - a.lap_number; });
        if (!done.length) throw new Error("no laps");
        var lap = done[0];
        var start = new Date(lap.date_start).getTime();
        var dur = lap.lap_duration * 1000;
        return buildTrack(leader, start, dur).then(function () {
          els.hint.textContent = "Track map ready · live";
        });
      }).catch(function (e) {
        els.hint.textContent = "Track outline pending…";
      });
  }
  function leaderNum() {
    var nums = Object.keys(state.positions);
    if (!nums.length) return null;
    return nums.sort(function (a, b) { return state.positions[a] - state.positions[b]; })[0];
  }

  /* ---------- replay (completed session) ---------- */
  function startReplay() {
    setStatus("off", "Replay · historical");
    els.hint.textContent = "Loading final classification…";
    return Promise.all([
      get("/session_result", { session_key: state.session.session_key }).catch(function () { return []; }),
      get("/laps", { session_key: state.session.session_key }).catch(function () { return []; })
    ]).then(function (res) {
      var results = res[0];
      var laps = res[1];
      if (results && results.length) {
        results.forEach(function (r) {
          state.positions[r.driver_number] = r.position;
          state.intervals[r.driver_number] = { gap: r.gap_to_leader, interval: r.interval };
        });
      }
      applyLaps(laps || []);
      renderBoard();
      var winner = results && results.length
        ? results.sort(function (a, b) { return a.position - b.position; })[0].driver_number
        : leaderNum();
      return loadFinalMap(winner);
    }).catch(function (e) {
      setStatus("err", "Replay unavailable");
      els.hint.textContent = "Could not load replay data.";
    });
  }

  function loadFinalMap(winner) {
    if (!winner) return Promise.resolve();
    return get("/laps", { session_key: state.session.session_key, driver_number: winner })
      .then(function (laps) {
        var done = laps.filter(function (l) { return l.lap_duration != null && !l.is_pit_out_lap; })
          .sort(function (a, b) { return b.lap_number - a.lap_number; });
        if (!done.length) throw new Error("no laps");
        var lap = done[0];
        var lapStart = new Date(lap.date_start).getTime();
        var lapEnd = lapStart + lap.lap_duration * 1000;
        return buildTrack(winner, lapStart, lap.lap_duration * 1000);
      })
      .then(function () {
        /* final positions: anchor to the winner's final lap, since the API's
           session date_end can outlive the last location sample */
        return get("/location", {
          session_key: state.session.session_key,
          date: [">" + iso(lapStart - 90000), "<" + iso(lapEnd + 120000)]
        });
      })
      .then(function (list) {
        var latest = latestBy(list, function (p) { return p.driver_number; }, function (p) { return p.date; });
        var any = false;
        Object.keys(latest).forEach(function (num) {
          var s = progressOf(latest[num].x, latest[num].y);
          if (s) { state.carPos[num] = s; any = true; }
        });
        if (any) { els.hint.textContent = "Final classification · " + Object.keys(state.carPos).length + " cars"; renderCars(); }
        else els.hint.textContent = "Final classification · track map ready";
      })
      .catch(function () { els.hint.textContent = "Final classification · map unavailable"; });
  }

  /* ---------- upcoming ---------- */
  function startUpcoming() {
    setStatus("off", "Upcoming race");
    els.hint.textContent = "Race has not started yet.";
    els.rows.innerHTML = '<div class="live__empty">The next race hasn\'t begun. Check back on race day.</div>';
  }

  /* ---------- rendering ---------- */
  function renderBoard() {
    var nums = Object.keys(state.positions)
      .filter(function (n) { return state.positions[n] != null; })
      .sort(function (a, b) { return state.positions[a] - state.positions[b]; });
    if (!nums.length) {
      if (state.mode === "replay" || state.mode === "live") {
        els.rows.innerHTML = '<div class="live__empty">Waiting for live position data…</div>';
      }
      return;
    }
    var maxLap = 1;
    Object.keys(state.lastLaps).forEach(function (k) { if (state.lastLaps[k].lap > maxLap) maxLap = state.lastLaps[k].lap; });
    els.lapCount.textContent = "Lap " + maxLap;

    var html = nums.map(function (num) {
      var d = state.drivers[num] || {};
      var pos = state.positions[num];
      var lap = state.lastLaps[num];
      var iv = state.intervals[num];
      var fl = state.fastest && state.fastest.driver == num;
      var gap = "";
      if (pos === 1) gap = "Leader";
      else if (iv) {
        if (iv.interval != null) gap = "+" + parseFloat(iv.interval).toFixed(3);
        else if (iv.gap != null && iv.gap !== "") gap = "+" + (isNaN(parseFloat(iv.gap)) ? iv.gap : parseFloat(iv.gap).toFixed(3));
      }
      return (
        '<div class="live-row' + (state.selected == num ? " is-selected" : "") + '" data-num="' + num + '" style="--c:' + colour(d.team_colour) + '">' +
          '<span class="lr-pos' + (pos <= 3 ? " lr-top" : "") + '">' + pos + "</span>" +
          '<span class="lr-num" style="background:' + colour(d.team_colour) + '">' + num + "</span>" +
          '<span class="lr-name">' + (d.name_acronym || num) + '<span class="lr-nat">' + (d.country_code || "") + "</span></span>" +
          (fl ? '<span class="lr-fl">FL</span>' : "") +
          '<span class="lr-lap">' + fmtLap(lap ? lap.time : null) + "</span>" +
          '<span class="lr-gap">' + gap + "</span>" +
        "</div>"
      );
    }).join("");
    els.rows.innerHTML = html;
    renderCars();
  }

  function renderCars() {
    if (!state.track.length) return;
    var order = Object.keys(state.carPos).sort(function (a, b) {
      return (state.positions[a] || 99) - (state.positions[b] || 99);
    });
    els.cars.innerHTML = "";
    order.forEach(function (num) {
      var d = state.drivers[num] || {};
      var p = pathPoint(state.carPos[num].s);
      var g = document.createElementNS(NS, "g");
      g.setAttribute("transform", "translate(" + p.x.toFixed(1) + " " + p.y.toFixed(1) + ")");
      var r = document.createElementNS(NS, "circle");
      r.setAttribute("r", 9);
      r.setAttribute("fill", colour(d.team_colour));
      r.setAttribute("stroke", "#fff");
      r.setAttribute("stroke-width", 1.6);
      var t = document.createElementNS(NS, "text");
      t.setAttribute("y", 4.5);
      t.setAttribute("text-anchor", "middle");
      t.setAttribute("font-size", 10);
      t.setAttribute("font-weight", 800);
      t.setAttribute("fill", "#fff");
      t.textContent = num;
      g.appendChild(r);
      g.appendChild(t);
      els.cars.appendChild(g);
    });
  }

  /* ---------- lap detail for a driver ---------- */
  function showLaps(num) {
    var d = state.drivers[num] || {};
    els.lapsTitle.textContent = (d.name_acronym || num) + " · last laps";
    els.laps.innerHTML = '<div class="live__empty">Loading lap times…</div>';
    els.lapsCard.hidden = false;
    els.lapsCard.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" });
    get("/laps", { session_key: state.session.session_key, driver_number: num })
      .then(function (list) {
        var laps = list.filter(function (l) { return l.lap_duration != null && !l.is_pit_out_lap; })
          .sort(function (a, b) { return b.lap_number - a.lap_number; })
          .slice(0, 6)
          .reverse();
        if (!laps.length) { els.laps.innerHTML = '<div class="live__empty">No lap data available.</div>'; return; }
        var best = Math.min.apply(null, laps.map(function (l) { return l.lap_duration; }));
        els.laps.innerHTML = laps.map(function (l) {
          return (
            '<div class="lap-chip' + (l.lap_duration === best ? " is-best" : "") + '">' +
              "<span>Lap " + l.lap_number + "</span>" +
              "<b>" + fmtLap(l.lap_duration) + "</b>" +
            "</div>"
          );
        }).join("");
      })
      .catch(function () { els.laps.innerHTML = '<div class="live__empty">Failed to load lap times.</div>'; });
  }

  /* ---------- events ---------- */
  function bind() {
    els.rows.addEventListener("click", function (e) {
      var row = e.target.closest(".live-row");
      if (!row) return;
      var num = row.getAttribute("data-num");
      state.selected = num;
      Array.prototype.forEach.call(els.rows.children, function (r) {
        r.classList.toggle("is-selected", r.getAttribute("data-num") === num);
      });
      showLaps(num);
    });
    if (els.lapsClose) els.lapsClose.addEventListener("click", function () { els.lapsCard.hidden = true; });
    if (els.refresh) els.refresh.addEventListener("click", function () { window.location.reload(); });
  }

  init();
})();