// sidebar.js — the ONE navigation menu for every admin page.
//
// Loaded as a plain (non-module) script as the very first thing inside <body>,
// so the sidebar exists before the page content paints — no flash of an
// un-navigated page. To add, rename or regroup a page, edit GROUPS below; every
// page picks it up. (It used to be hand-copied into 13 HTML files.)
//
// auth-gate.js puts the signed-in account + Sign out button into
// #rb-side-account once login is confirmed.
(function () {
  var GROUPS = [
    { title: 'Agent', links: [
      ['Terminal', 'terminal.html'],
    ] },
    { title: 'Leads & Painters', links: [
      ['Leads', 'leads.html'],
      ['Applications', 'applications.html'],
      ['Painters', 'painters.html'],
      ['Reviews', 'reviews.html'],
    ] },
    { title: 'Marketing', links: [
      ['Analytics', 'analytics.html'],
      ['SEO', 'seo.html'],
      ['Google Ads', 'google-ads.html'],
      ['Ads', 'ads.html'],
      ['Post Generator', 'post-generator.html'],
      ['Budget', 'budget.html'],
      ['Imagery', 'proposals.html'],
    ] },
    { title: 'Website', links: [
      // The News page includes the assistant (which replaced Content Studio),
      // the publishing timer and article ideas.
      ['News', 'news.html'],
      ['Taxonomy', 'taxonomy.html'],
    ] },
    { title: 'Settings', links: [
      ['Alerts & Phone', 'alerts.html'],
      ['Users', 'users.html'],
    ] },
  ];

  // Sub-pages that belong under another menu item.
  var PARENT = {
    'selections.html': 'proposals.html',
    'news-studio.html': 'news.html', // retired; redirects to the News assistant
    'index.html': 'leads.html',
    '': 'leads.html',
  };

  var page = (location.pathname.split('/').pop() || '').toLowerCase();
  var current = PARENT[page] || page;

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }

  var nav = GROUPS.map(function (g) {
    return '<div class="rb-side__group">' +
      '<div class="rb-side__group-title">' + esc(g.title) + '</div>' +
      g.links.map(function (l) {
        var on = l[1] === current;
        return '<a class="rb-side__link' + (on ? ' is-active' : '') + '" href="' + l[1] + '"' +
          (on ? ' aria-current="page"' : '') + '>' + esc(l[0]) + '</a>';
      }).join('') +
    '</div>';
  }).join('');

  var html =
    // Phone-only top bar with the menu button.
    '<div class="rb-topbar">' +
      '<button type="button" class="rb-topbar__btn" aria-label="Open menu" aria-controls="rb-side" aria-expanded="false">&#9776;</button>' +
      '<img src="red-brush-icon-logo.svg" alt="" class="rb-topbar__logo">' +
      '<span class="rb-topbar__title">Red Brush Admin</span>' +
    '</div>' +
    '<div class="rb-scrim" hidden></div>' +
    '<aside class="rb-side" id="rb-side" aria-label="Admin navigation">' +
      '<a class="rb-side__brand" href="leads.html">' +
        '<img src="red-brush-icon-logo.svg" alt="" class="rb-side__logo">' +
        '<span class="rb-side__name">Red Brush</span>' +
        '<span class="rb-side__sub">Admin Dashboard</span>' +
      '</a>' +
      '<nav class="rb-side__nav">' + nav + '</nav>' +
      '<div class="rb-side__account" id="rb-side-account"></div>' +
    '</aside>';

  document.body.insertAdjacentHTML('afterbegin', html);
  document.body.classList.add('has-rb-side');

  // Phone drawer.
  var btn = document.querySelector('.rb-topbar__btn');
  var scrim = document.querySelector('.rb-scrim');
  function setOpen(open) {
    document.body.classList.toggle('rb-side-open', open);
    btn.setAttribute('aria-expanded', String(open));
    scrim.hidden = !open;
  }
  btn.addEventListener('click', function () { setOpen(!document.body.classList.contains('rb-side-open')); });
  scrim.addEventListener('click', function () { setOpen(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });
})();
