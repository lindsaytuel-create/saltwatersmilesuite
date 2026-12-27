// Smooth scroll for nav links
document.querySelectorAll('a[href^="#"]').forEach(link => {
  link.addEventListener('click', e => {
    const target = document.querySelector(link.getAttribute('href'));
    // research topic panels are opened by their own script below
    if (target && !target.classList.contains('r-panel')) {
      e.preventDefault();
      target.scrollIntoView({ behavior: 'smooth' });
    }
  });
});

// Phone & tablet menu: the Menu button opens and closes the link list
(function () {
  var btn = document.querySelector('.nav-toggle');
  var nav = btn && btn.closest('nav');
  var links = nav && nav.querySelector('.nav-links');
  if (!links) return;
  var label = btn.querySelector('.nav-toggle-text');

  // hide dropdown items that just repeat their section link (Overview, Whitening & Gems)
  nav.querySelectorAll('.nav-has-dropdown').forEach(function (item) {
    var top = item.querySelector('a');
    item.querySelectorAll('.nav-sub a').forEach(function (a) {
      if (top && a.getAttribute('href') === top.getAttribute('href')) {
        a.parentNode.classList.add('nav-sub-same');
      }
    });
  });

  function setOpen(open) {
    nav.classList.toggle('nav--open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (label) label.textContent = open ? 'Close' : 'Menu';
  }

  btn.addEventListener('click', function () {
    setOpen(!nav.classList.contains('nav--open'));
  });

  // close on Escape, on a tap outside the menu, or after choosing a link
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && nav.classList.contains('nav--open')) {
      setOpen(false);
      btn.focus();
    }
  });
  document.addEventListener('click', function (e) {
    if (nav.classList.contains('nav--open') && !nav.contains(e.target)) setOpen(false);
  });
  links.addEventListener('click', function (e) {
    if (e.target.closest('a')) setOpen(false);
  });

  // reset if the screen widens past the phone layout (e.g. rotating a tablet)
  var wide = window.matchMedia('(min-width: 901px)');
  var reset = function () { if (wide.matches) setOpen(false); };
  if (wide.addEventListener) wide.addEventListener('change', reset);
  else if (wide.addListener) wide.addListener(reset);
})();

// Therapy pages: on phones the section links scroll sideways in one row;
// start that row at the current page so its link is in view
(function () {
  var row = document.querySelector('.t-subnav-links');
  var current = row && row.querySelector('a.active');
  if (!current || row.scrollWidth <= row.clientWidth) return;
  var li = current.parentNode;
  row.scrollLeft = Math.max(0, li.offsetLeft - (row.clientWidth - li.offsetWidth) / 2);
})();

// Research page: the topic cards show one topic at a time.
// Links like therapy-resources.html#tongue-tie open that topic.
(function () {
  var nav = document.querySelector('.r-topics');
  if (!nav) return;
  var cards = Array.prototype.slice.call(nav.querySelectorAll('.r-topic'));
  var panels = cards.map(function (c) { return document.getElementById(c.getAttribute('aria-controls')); });
  var ids = panels.map(function (p) { return p.id; });

  function show(id, scroll) {
    if (ids.indexOf(id) < 0) id = ids[0];
    panels.forEach(function (p, i) {
      var on = p.id === id;
      p.hidden = !on;
      if (on) cards[i].setAttribute('aria-current', 'true');
      else cards[i].removeAttribute('aria-current');
    });
    if (scroll) {
      var panel = document.getElementById(id);
      var top = panel.getBoundingClientRect().top;
      // only scroll when the topic would open out of view
      if (top < 60 || top > window.innerHeight * 0.65) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  var start = location.hash.slice(1);
  show(start, false);
  if (ids.indexOf(start) >= 0) {
    requestAnimationFrame(function () { document.getElementById(start).scrollIntoView(); });
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[href^="#"]');
    if (!a) return;
    var id = a.getAttribute('href').slice(1);
    if (ids.indexOf(id) < 0) return;
    e.preventDefault();
    show(id, true);
    if (history.replaceState) history.replaceState(null, '', '#' + id);
  });

  window.addEventListener('hashchange', function () {
    var id = location.hash.slice(1);
    if (ids.indexOf(id) >= 0) show(id, true);
  });
})();
