// Draft pages menu: a gold "Drafts" dropdown in the top bar, right after the "PNW WSO site" button, listing the
// pages still in review. To publish a page, add it to MENUS in assets/site-nav.js and remove it from DRAFTS below.
(function () {
  // Pages still in review. Published pages are in the top-bar menus (assets/site-nav.js).
  var DRAFTS = [
    ['coaches.html', 'Coaches section'], ['athletes.html', 'Athletes section'], ['wso.html', 'WSO section'],
    ['shadow.html', 'Coach shadowing'], ['quarterly-draft.html', 'Quarterly update draft']
  ];
  var right = document.querySelector('.topbar .topbar-right');
  if (!right || right.querySelector('.draft-menu')) return;
  var here = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  var css = document.createElement('style');
  css.textContent =
    '.draft-menu{position:relative}' +
    '.topbar .draft-menu > button{font:700 11.5px Inter,system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;padding:9px 11px 9px 13px;cursor:pointer;background:#E0B025;color:#08172A;border:1.5px solid #E0B025;border-radius:999px;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center}' +
    '.topbar .draft-menu > button:hover,.topbar .draft-menu > button[aria-expanded="true"]{background:#08172A;border-color:#08172A;color:#F8F8F8}' +
    '.topbar .draft-menu > button.here{border-color:#08172A}' +
    '.draft-menu > button::after{content:"";display:inline-block;width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg);margin:-3px 0 0 7px}' +
    '.draft-menu > button:focus-visible{outline:2px solid #08172A;outline-offset:2px}' +
    '@media (max-width:640px){.topbar .draft-menu > button{min-height:44px;padding:10px 14px;font-size:12px;letter-spacing:.06em;width:100%}.topbar-right .draft-menu{flex:1 1 40%;min-width:0}}' +
    '.draft-panel{position:absolute;top:calc(100% + 8px);left:0;z-index:50;min-width:240px;background:#FFFFFF;border:1px solid #CECECD;border-top:4px solid #E0B025;border-radius:12px;box-shadow:0 12px 32px rgba(8,23,42,.16);padding:6px;display:grid}' +
    '.draft-panel[hidden]{display:none}' +
    '.draft-panel p{margin:4px 12px 6px;font:600 11px Inter,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#7A5B00}' +
    '.draft-panel a{display:block;padding:10px 12px;border-radius:8px;color:#08172A;text-decoration:none;font:500 14.5px Inter,system-ui,sans-serif;white-space:nowrap}' +
    '.draft-panel a:hover,.draft-panel a:focus-visible{background:#FBF4DE;outline:none}' +
    '.draft-panel a[aria-current="page"]{font-weight:700;box-shadow:inset 3px 0 0 #E0B025}' +
    '@media print{.draft-menu{display:none}}';
  document.head.appendChild(css);

  var wrap = document.createElement('div'); wrap.className = 'draft-menu';
  var btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'Drafts';
  btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'draftp');
  btn.setAttribute('aria-label', 'Draft pages in review');
  var panel = document.createElement('nav'); panel.className = 'draft-panel'; panel.id = 'draftp'; panel.hidden = true;
  panel.setAttribute('aria-label', 'Draft pages in review');
  panel.innerHTML = '<p>In review, may change</p>' + DRAFTS.map(function (p) {
    return '<a href="' + p[0] + '"' + (p[0] === here ? ' aria-current="page"' : '') + '>' + p[1] + '</a>';
  }).join('');
  if (DRAFTS.some(function (p) { return p[0] === here; })) btn.classList.add('here');
  wrap.appendChild(btn); wrap.appendChild(panel);

  // place it right after the "PNW WSO site" button; fall back to the end of the top bar
  var site = [].filter.call(right.querySelectorAll('a'), function (a) { return /pnwwsoweightlifting\.com/.test(a.href); })[0];
  if (site && site.parentNode === right) right.insertBefore(wrap, site.nextSibling); else right.appendChild(wrap);

  function close() { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
  btn.addEventListener('click', function (e) {
    if (!panel.hidden) { close(); return; }
    panel.hidden = false; btn.setAttribute('aria-expanded', 'true');
    panel.style.left = '0px';
    var r = panel.getBoundingClientRect(), over = r.right - (document.documentElement.clientWidth - 8);
    if (over > 0) panel.style.left = -over + 'px';
    var a = panel.querySelector('a'); if (e.detail === 0 && a) a.focus();
  });
  // capture phase, so clicks on the other top-bar menus (which stop propagation) still close this one
  document.addEventListener('click', function (e) { if (!panel.hidden && !wrap.contains(e.target)) close(); }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) { close(); btn.focus(); } });
})();
