// Top-bar menus on every page: Coaches, Athletes and WSO, each a short list of the site's public pages.
// Edit MENUS to add or move a page. (Draft pages are reached from the gold draft bar, assets/draft-bar.js.)
(function () {
  var MENUS = [
    ['Coaches', [['planner.html', 'Season planner'], ['roster.html', 'Qualifying tracker'], ['qualifying-totals.html', '2027 qualifying totals']]],
    ['Athletes', [['rankings.html', 'Rankings'], ['season-bests.html', 'Season bests'], ['outstanding-athletes.html', 'Outstanding athletes'],
                  ['club-standings.html', 'Club standings'], ['adaptive-results.html', 'Adaptive results']]],
    ['WSO', [['index.html', 'Competition calendar'], ['referees.html', 'Referees & officials'], ['quarterly-update.html', 'Quarterly updates'],
             ['mailto:pnw.wso.mira@gmail.com', 'Questions? Email the WSO']]]
  ];
  var right = document.querySelector('.topbar .topbar-right');
  if (!right || right.querySelector('.nav-menu')) return;
  var here = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  if (here === 'quarterly-2026-08.html') here = 'quarterly-update.html';

  var css = document.createElement('style');
  css.textContent =
    '.nav-menu{position:relative}' +
    '.topbar .nav-menu > button{font:600 11.5px Inter,system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;padding:9px 11px 9px 13px;cursor:pointer;background:transparent;color:#08172A;border:1.5px solid currentColor;border-radius:999px;white-space:nowrap;display:inline-flex;align-items:center}' +
    '.topbar .nav-menu > button:hover{background:#08172A;color:#F8F8F8}' +
    '@media (max-width:640px){.topbar .nav-menu > button{min-height:40px;padding:8px 12px;font-size:11.5px;letter-spacing:.06em}}' +
    '.nav-menu > button::after{content:"";display:inline-block;width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg);margin:-3px 0 0 7px}' +
    '.topbar .nav-menu > button[aria-expanded="true"]{background:#08172A;color:#F8F8F8;transition:none}' +
    '.topbar .nav-menu > button.here{box-shadow:inset 0 -3px 0 #E0B025}' +
    '.nav-panel{position:absolute;top:calc(100% + 8px);left:0;z-index:50;min-width:230px;background:#FFFFFF;border:1px solid #CECECD;border-radius:12px;box-shadow:0 12px 32px rgba(8,23,42,.16);padding:6px;display:grid}' +
    '.nav-panel[hidden]{display:none}' +
    '.nav-panel a{display:block;padding:10px 12px;border-radius:8px;color:#08172A;text-decoration:none;font:500 14.5px Inter,system-ui,sans-serif;letter-spacing:0;text-transform:none;white-space:nowrap}' +
    '.nav-panel a:hover,.nav-panel a:focus-visible{background:#ECECEB;outline:none}' +
    '.nav-panel a[aria-current="page"]{font-weight:700;box-shadow:inset 3px 0 0 #E0B025}' +
    '@media print{.nav-menu{display:none}}';
  document.head.appendChild(css);

  // keep the page's own button style (.pill-btn) so the menus match the Calendar and Rankings buttons
  var before = [].filter.call(right.querySelectorAll('a.pill-btn'), function (a) { return /pnwwsoweightlifting\.com/.test(a.href); })[0] || null;
  var open = null;
  function close() { if (open) { open.btn.setAttribute('aria-expanded', 'false'); open.panel.hidden = true; open = null; } }
  MENUS.forEach(function (m, i) {
    var wrap = document.createElement('div'); wrap.className = 'nav-menu';
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'pill-btn dark'; btn.textContent = m[0];
    btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'navp' + i);
    var panel = document.createElement('div'); panel.className = 'nav-panel'; panel.id = 'navp' + i; panel.hidden = true;
    panel.innerHTML = m[1].map(function (p) { return '<a href="' + p[0] + '"' + (p[0] === here ? ' aria-current="page"' : '') + '>' + p[1] + '</a>'; }).join('');
    if (m[1].some(function (p) { return p[0] === here; })) btn.classList.add('here');
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var was = open && open.btn === btn; close(); if (was) return;
      panel.hidden = false; btn.setAttribute('aria-expanded', 'true'); open = { btn: btn, panel: panel };
      panel.style.left = '0px';
      var r = panel.getBoundingClientRect(), over = r.right - (document.documentElement.clientWidth - 8);
      if (over > 0) panel.style.left = -over + 'px';
      var a = panel.querySelector('a'); if (e.detail === 0 && a) a.focus();
    });
    wrap.appendChild(btn); wrap.appendChild(panel);
    right.insertBefore(wrap, before);
  });
  document.addEventListener('click', function (e) { if (open && !open.panel.contains(e.target)) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && open) { var b = open.btn; close(); b.focus(); } });
})();
