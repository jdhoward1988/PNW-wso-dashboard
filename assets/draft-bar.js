// Draft section bar: a clearly labeled row linking the three draft sections (Coaches, Athletes, WSO
// resources), with a second row of the pages inside the section you're in. It sits under the top bar
// on every page. To publish a page for real, move its link into the top bar and out of SECTIONS below.
(function () {
  var SECTIONS = [
    { href: 'coaches.html', label: 'Coaches', pages: [
      ['planner.html', 'Season planner'], ['roster.html', 'Qualifying tracker'],
      ['qualifying-totals.html', '2027 qualifying totals'], ['shadow.html', 'Coach shadowing']] },
    { href: 'athletes.html', label: 'Athletes', pages: [
      ['rankings.html', 'Rankings'], ['season-bests.html', 'Season bests'], ['outstanding-athletes.html', 'Outstanding athletes'],
      ['club-standings.html', 'Club standings'], ['adaptive-results.html', 'Adaptive results']] },
    { href: 'wso.html', label: 'WSO resources', pages: [
      ['referees.html', 'Referees'], ['quarterly-update.html', 'Quarterly update']] }
  ];
  var top = document.querySelector('.topbar');
  if (!top || document.querySelector('.draftbar')) return;
  var here = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  // the section you're in: its own page, or a page listed in it (rankings sits in Athletes only when opened from there)
  var cur = SECTIONS.filter(function (s) { return s.href === here; })[0] ||
            SECTIONS.filter(function (s) { return here !== 'rankings.html' && s.pages.some(function (p) { return p[0] === here; }); })[0];

  var css = document.createElement('style');
  css.textContent =
    '.draftbar{background:#FBF4DE;border-bottom:1px solid #E8D9A6;font-family:Inter,system-ui,sans-serif}' +
    '.draftbar .db-in{max-width:var(--wrap,1080px);margin:0 auto;padding:10px max(16px,env(safe-area-inset-right,0px)) 10px max(16px,env(safe-area-inset-left,0px));display:flex;align-items:center;gap:10px 14px;flex-wrap:wrap}' +
    '.draftbar .db-label{display:inline-flex;align-items:center;gap:8px;font-weight:700;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#08172A;white-space:nowrap}' +
    '.draftbar .db-label b{background:#E0B025;color:#08172A;border-radius:999px;padding:3px 9px;letter-spacing:.12em}' +
    '.draftbar .db-label span{font-weight:600;color:#7A5B00;letter-spacing:.06em;text-transform:none;font-size:12px}' +
    '.draftbar nav{display:flex;gap:6px;flex-wrap:wrap}' +
    '.draftbar a{color:#08172A;text-decoration:none;border:1.5px solid #08172A;border-radius:999px;padding:5px 12px;font-weight:600;font-size:11px;letter-spacing:.06em;text-transform:uppercase;white-space:nowrap;background:transparent}' +
    '.draftbar a:hover{background:#FFFFFF}' +
    '.draftbar a[aria-current="page"],.draftbar a.in{background:#08172A;color:#F8F8F8}' +
    '.draftbar .db-sub{border-top:1px solid #E8D9A6;background:#FDF9EC}' +
    '.draftbar .db-sub .db-in{padding-top:8px;padding-bottom:8px}' +
    '.draftbar .db-sub a{border-color:#C9B26A;font-size:10.5px;padding:4px 11px}' +
    '.draftbar .db-sub a[aria-current="page"]{border-color:#08172A}' +
    '.draftbar .db-sub .db-here{font-size:11px;font-weight:700;color:#7A5B00;letter-spacing:.1em;text-transform:uppercase;white-space:nowrap}' +
    '.draftbar a:focus-visible{outline:2px solid #E0B025;outline-offset:2px}' +
    // phones: each row scrolls sideways, so the bar doesn't push the page down
    '@media (max-width:640px){.draftbar .db-in{flex-wrap:nowrap;padding-top:7px;padding-bottom:7px;gap:10px}.draftbar .db-label span{display:none}' +
    '.draftbar nav{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding:2px;margin-right:calc(-1*max(16px,env(safe-area-inset-right,0px)));padding-right:16px}.draftbar nav::-webkit-scrollbar{display:none}.draftbar a{padding:7px 12px}.draftbar .db-sub .db-here{display:none}}' +
    '@media print{.draftbar{display:none}}';
  document.head.appendChild(css);

  var link = function (href, label, cls) {
    return '<a href="' + href + '"' + (href === here ? ' aria-current="page"' : '') + (cls ? ' class="' + cls + '"' : '') + '>' + label + '</a>';
  };
  var bar = document.createElement('div');
  bar.className = 'draftbar';
  bar.setAttribute('role', 'navigation');
  bar.setAttribute('aria-label', 'Draft sections in review');
  var html = '<div class="db-in"><span class="db-label"><b>Draft</b><span>In review, may change</span></span><nav>' +
    SECTIONS.map(function (s) { return link(s.href, s.label, s === cur && s.href !== here ? 'in' : ''); }).join('') + '</nav></div>';
  if (cur) html += '<div class="db-sub"><div class="db-in"><span class="db-here">' + cur.label + '</span><nav aria-label="' + cur.label + ' pages">' +
    cur.pages.map(function (p) { return link(p[0], p[1]); }).join('') + '</nav></div></div>';
  bar.innerHTML = html;
  top.insertAdjacentElement('afterend', bar);
  [].forEach.call(bar.querySelectorAll('nav'), function (nav) {
    var a = nav.querySelector('a[aria-current],a.in');
    if (a && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = a.offsetLeft - nav.offsetLeft - 12;
  });
})();
