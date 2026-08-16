/* ==========================================================================
   GRIDLINE — vanilla JS: injection, reveal, counters, tilt, parallax
   No frameworks. No network requests.
   ========================================================================== */
(function () {
  "use strict";

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- 1. Inject the 2026 team grid ---------- */
  var TEAMS = [
    {
      name: "McLaren", mono: "M", chassis: "MCL40 · Mercedes", c: "#ff8000", c2: "#ffc14d",
      drivers: [
        { num: "1",  name: "Lando Norris", nat: "GBR" },
        { num: "81", name: "Oscar Piastri", nat: "AUS" }
      ]
    },
    {
      name: "Ferrari", mono: "SF", chassis: "SF-26 · Ferrari", c: "#e10600", c2: "#ff5a00",
      drivers: [
        { num: "16", name: "Charles Leclerc", nat: "MON" },
        { num: "44", name: "Lewis Hamilton", nat: "GBR" }
      ]
    },
    {
      name: "Red Bull Racing", mono: "RB", chassis: "RB22 · Red Bull Ford", c: "#1e2b5e", c2: "#e10600",
      drivers: [
        { num: "3", name: "Max Verstappen", nat: "NED" },
        { num: "6", name: "Isack Hadjar", nat: "FRA" }
      ]
    },
    {
      name: "Mercedes", mono: "M", chassis: "F1 W17 · Mercedes", c: "#00d2be", c2: "#7bffe8",
      drivers: [
        { num: "63", name: "George Russell", nat: "GBR" },
        { num: "12", name: "Andrea Kimi Antonelli", nat: "ITA" }
      ]
    },
    {
      name: "Williams", mono: "W", chassis: "FW48 · Mercedes", c: "#005aff", c2: "#6fc7ff",
      drivers: [
        { num: "55", name: "Carlos Sainz", nat: "ESP" },
        { num: "23", name: "Alex Albon", nat: "THA" }
      ]
    },
    {
      name: "Aston Martin", mono: "AM", chassis: "AMR26 · Honda", c: "#0f5c4d", c2: "#38d6a5",
      drivers: [
        { num: "14", name: "Fernando Alonso", nat: "ESP" },
        { num: "18", name: "Lance Stroll", nat: "CAN" }
      ]
    },
    {
      name: "Racing Bulls", mono: "RB", chassis: "VCARB 03 · Red Bull Ford", c: "#5a3fa8", c2: "#72e0ff",
      drivers: [
        { num: "30", name: "Liam Lawson", nat: "NZL" },
        { num: "41", name: "Arvid Lindblad", nat: "GBR" }
      ]
    },
    {
      name: "Haas", mono: "H", chassis: "VF-26 · Ferrari", c: "#d40000", c2: "#8a8a8a",
      drivers: [
        { num: "31", name: "Esteban Ocon", nat: "FRA" },
        { num: "87", name: "Oliver Bearman", nat: "GBR" }
      ]
    },
    {
      name: "Audi", mono: "A", chassis: "R26 · Audi", c: "#b00020", c2: "#4a4a4a",
      drivers: [
        { num: "27", name: "Nico Hülkenberg", nat: "GER" },
        { num: "5",  name: "Gabriel Bortoleto", nat: "BRA" }
      ]
    },
    {
      name: "Alpine", mono: "A", chassis: "A526 · Mercedes", c: "#0b3b8c", c2: "#ff6bb5",
      drivers: [
        { num: "10", name: "Pierre Gasly", nat: "FRA" },
        { num: "43", name: "Franco Colapinto", nat: "ARG" }
      ]
    },
    {
      name: "Cadillac", mono: "C", chassis: "MAC-26 · Ferrari", c: "#c8a43c", c2: "#3a3a3a",
      drivers: [
        { num: "11", name: "Sergio Pérez", nat: "MEX" },
        { num: "77", name: "Valtteri Bottas", nat: "FIN" }
      ]
    }
  ];

  var teamsEl = document.getElementById("teams");
  if (teamsEl) {
    teamsEl.innerHTML = TEAMS.map(function (t) {
      var rows = t.drivers.map(function (d) {
        return (
          '<div class="driver-row">' +
            '<span class="driver-num">' + d.num + "</span>" +
            '<span class="driver-name">' + d.name + "</span>" +
            '<span class="driver-nat">' + d.nat + "</span>" +
          "</div>"
        );
      }).join("");
      return (
        '<article class="team reveal" style="--c:' + t.c + ";--c2:" + t.c2 + '">' +
          '<div class="team__mono">' + t.mono + "</div>" +
          '<div class="team__name">' + t.name + "</div>" +
          '<div class="team__chassis">' + t.chassis + "</div>" +
          '<div class="team__drivers">' + rows + "</div>" +
        "</article>"
      );
    }).join("");
  }

  /* ---------- 2. Reveal-on-scroll ---------- */
  var reveals = document.querySelectorAll(".reveal");
  if (!reduced && "IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.15, rootMargin: "0px 0px -8% 0px" });

    reveals.forEach(function (el, i) {
      el.style.setProperty("--d", (i % 6) * 90 + "ms");
      io.observe(el);
    });
  } else {
    reveals.forEach(function (el) { el.classList.add("in"); });
  }

  /* ---------- 3. Animated counters ---------- */
  function animateCount(el) {
    var target = parseInt(el.getAttribute("data-count"), 10) || 0;
    var dur = 1600;
    var start = null;
    function frame(ts) {
      if (!start) start = ts;
      var p = Math.min((ts - start) / dur, 1);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * eased).toLocaleString("en-US");
      if (p < 1) requestAnimationFrame(frame);
      else el.textContent = target.toLocaleString("en-US");
    }
    requestAnimationFrame(frame);
  }

  var counters = document.querySelectorAll(".stat__num");
  if ("IntersectionObserver" in window && !reduced) {
    var cio = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          animateCount(entry.target);
          cio.unobserve(entry.target);
        }
      });
    }, { threshold: 0.4 });
    counters.forEach(function (c) { cio.observe(c); });
  } else {
    counters.forEach(function (c) {
      c.textContent = parseInt(c.getAttribute("data-count"), 10).toLocaleString("en-US");
    });
  }

  /* ---------- 4. Scroll: progress bar + nav state ---------- */
  var bar = document.getElementById("progressBar");
  var nav = document.getElementById("nav");

  function onScroll() {
    var doc = document.documentElement;
    var max = doc.scrollHeight - window.innerHeight;
    var p = max > 0 ? (window.scrollY / max) * 100 : 0;
    if (bar) bar.style.width = p + "%";
    if (nav) nav.classList.toggle("scrolled", window.scrollY > 40);
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ---------- 5. Card tilt (team cards & legend cards) ---------- */
  function tilt(el, ev) {
    var r = el.getBoundingClientRect();
    var x = (ev.clientX - r.left) / r.width - 0.5;
    var y = (ev.clientY - r.top) / r.height - 0.5;
    el.style.transform =
      "perspective(900px) rotateX(" + (-y * 6).toFixed(2) + "deg) rotateY(" + (x * 6).toFixed(2) + "deg) translateY(-3px)";
  }
  function untilt(el) { el.style.transform = "perspective(900px) rotateX(0deg) rotateY(0deg)"; }

  if (!reduced) {
    document.querySelectorAll(".team, .legend").forEach(function (card) {
      card.addEventListener("mousemove", function (e) { tilt(card, e); });
      card.addEventListener("mouseleave", function () { untilt(card); });
    });
  }

  /* ---------- 6. Hero parallax ---------- */
  if (!reduced) {
    var titleLines = document.querySelectorAll(".hero__title-line");
    var hero = document.querySelector(".hero");
    if (hero) {
      window.addEventListener("scroll", function () {
        var y = window.scrollY;
        if (y > window.innerHeight) return;
        titleLines.forEach(function (l, i) {
          l.style.transform = "translateY(" + y * 0.12 * (i === 0 ? -1 : 1) + "px)";
        });
        var sub = document.querySelector(".hero__sub");
        var actions = document.querySelector(".hero__actions");
        if (sub) sub.style.transform = "translateY(" + y * 0.05 + "px)";
        if (actions) actions.style.transform = "translateY(" + y * 0.05 + "px)";
      }, { passive: true });
    }
  }

  /* ---------- 7. Smooth anchor scroll with offset ---------- */
  document.querySelectorAll('a[href^="#"]').forEach(function (link) {
    link.addEventListener("click", function (e) {
      var id = link.getAttribute("href");
      if (id === "#") return;
      var target = document.querySelector(id);
      if (!target) return;
      e.preventDefault();
      var top = target.getBoundingClientRect().top + window.scrollY - 70;
      window.scrollTo({ top: top, behavior: reduced ? "auto" : "smooth" });
    });
  });
})();