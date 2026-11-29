// Draft pages bar: a clearly labeled row of links to the pages still in review. It sits under the top bar on
// every page. To publish a page, add it to MENUS in assets/site-nav.js and remove it from DRAFTS below.
(function () {
  // Pages still in review. Published pages are in the top-bar menus (assets/site-nav.js).
  var DRAFTS = [
    ['coaches.html', 'Coaches section'], ['athletes.html', 'Athletes section'], ['wso.html', 'WSO section'],
    ['shadow.html', 'Coach shadowing'], ['quarterly-draft.html', 'Quarterly update draft']
  ];
  var top = document.querySelector('.topbar');
  if (!top || document.querySelector('.draftbar')) return;
  var here = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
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

  var bar = document.createElement('div');
  bar.className = 'draftbar';
  bar.setAttribute('role', 'navigation');
  bar.setAttribute('aria-label', 'Draft pages in review');
  bar.innerHTML = '<div class="db-in"><span class="db-label"><b>Draft pages</b><span>In review, may change</span></span><nav>' +
    DRAFTS.map(function (p) { return '<a href="' + p[0] + '"' + (p[0] === here ? ' aria-current="page"' : '') + '>' + p[1] + '</a>'; }).join('') + '</nav></div>';
  top.insertAdjacentElement('afterend', bar);
  var nav = bar.querySelector('nav'), cur = nav.querySelector('a[aria-current]');
  if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = cur.offsetLeft - nav.offsetLeft - 12;
})();
