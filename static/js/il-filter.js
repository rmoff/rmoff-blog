/**
 * Interesting Links — interactive filter
 *
 * Features:
 *   1. "Show top picks only" toggle hides non-🔥 list items
 *      (links to rmoff.net are always kept visible, as are the
 *      sub-bullets of a 🔥 / rmoff.net item)
 */
(function () {
  'use strict';

  var article = document.querySelector('.article');
  if (!article) return;

  // ── Identify link sections ──────────────────────────────────────────
  // The il-header shortcode renders as an admonitionblock.tip somewhere
  // inside <article>. Depending on the post's structure it may be a direct
  // child of the article, nested inside a preceding sect1 (preamble), or
  // nested inside a .paragraph wrapper (asciidoctor wraps standalone-line
  // shortcode output). We want the top-level child of <article> that
  // contains the tip block, so its nextElementSibling chain walks the
  // sect1 link sections.
  var tipBlock = article.querySelector('.admonitionblock.tip');
  if (!tipBlock) return;

  var marker = tipBlock;
  while (marker.parentNode && marker.parentNode !== article) {
    marker = marker.parentNode;
  }

  // Walk forward through siblings to collect link sections
  var linkSections = [];
  var cursor = marker.nextElementSibling;
  while (cursor) {
    if (cursor.classList.contains('sect1')) {
      linkSections.push(cursor);
    }
    cursor = cursor.nextElementSibling;
  }

  if (linkSections.length === 0) return;

  // ── Build toolbar ───────────────────────────────────────────────────
  var toolbar = document.createElement('div');
  toolbar.className = 'il-toolbar';
  toolbar.innerHTML =
    '<div class="il-toolbar-inner">' +
      '<label class="il-toggle" id="il-fire-toggle">' +
        '<input type="checkbox" id="il-fire-cb">' +
        '<span class="il-toggle-track">' +
          '<span class="il-toggle-knob"></span>' +
        '</span>' +
        '<span class="il-toggle-label">\uD83D\uDD25 Top picks only</span>' +
      '</label>' +
      '<span class="il-count" id="il-count">&nbsp;</span>' +
    '</div>';

  // Insert toolbar right before the first link section
  linkSections[0].parentNode.insertBefore(toolbar, linkSections[0]);

  // ── Mark link sections ─────────────────────────────────────────────
  linkSections.forEach(function (section) {
    section.dataset.ilSection = 'true';
  });

  // ── 🔥 filter logic ────────────────────────────────────────────────
  var fireCheckbox = document.getElementById('il-fire-cb');
  var countEl = document.getElementById('il-count');

  // A pick is anything containing a 🔥 or a link to rmoff.net.
  function isPick(el) {
    if ((el.textContent || '').indexOf('\uD83D\uDD25') !== -1) return true; // 🔥
    var links = el.querySelectorAll('a');
    for (var i = 0; i < links.length; i++) {
      if (links[i].href && links[i].href.indexOf('rmoff.net') !== -1) return true;
    }
    return false;
  }

  // Is the <li> itself a pick, ignoring anything in its nested lists?
  function isOwnPick(li) {
    var copy = li.cloneNode(true);
    var nested = copy.querySelectorAll('ul, ol');
    for (var i = 0; i < nested.length; i++) nested[i].remove();
    return isPick(copy);
  }

  // Does an ancestor <li> (within this section) pick this item up as a sub-bullet?
  function hasPickedAncestor(li, sectionBody) {
    var ancestor = li.parentElement && li.parentElement.closest('li');
    while (ancestor && sectionBody.contains(ancestor)) {
      if (isOwnPick(ancestor)) return true;
      ancestor = ancestor.parentElement && ancestor.parentElement.closest('li');
    }
    return false;
  }

  function applyFilter() {
    var fireOnly = fireCheckbox.checked;
    var totalVisible = 0;
    var totalAll = 0;

    linkSections.forEach(function (section) {
      var sectionBody = section.querySelector('.sectionbody');
      if (!sectionBody) return;

      // Get all <li> in this section, excluding those inside admonition/quote blocks
      var allItems = sectionBody.querySelectorAll('li');
      var items = [];
      for (var j = 0; j < allItems.length; j++) {
        if (!allItems[j].closest('.admonitionblock, .quoteblock')) {
          items.push(allItems[j]);
        }
      }
      var sectionVisible = 0;

      items.forEach(function (li) {
        totalAll++;

        if (!fireOnly) {
          li.classList.remove('il-hidden');
          sectionVisible++;
          totalVisible++;
          return;
        }

        if (isPick(li) || hasPickedAncestor(li, sectionBody)) {
          li.classList.remove('il-hidden');
          sectionVisible++;
          totalVisible++;
        } else {
          li.classList.add('il-hidden');
        }
      });

      // Hide entire section if nothing visible
      if (fireOnly && sectionVisible === 0) {
        section.classList.add('il-section-empty');
      } else {
        section.classList.remove('il-section-empty');
      }

      // Hide subsections (=== / ====) whose items are all filtered out.
      // Subsections with no list items (e.g. just a quote) are left alone.
      var subsections = sectionBody.querySelectorAll('.sect2, .sect3');
      for (var k = 0; k < subsections.length; k++) {
        var subItems = 0;
        var subVisible = 0;
        for (var m = 0; m < items.length; m++) {
          if (subsections[k].contains(items[m])) {
            subItems++;
            if (!items[m].classList.contains('il-hidden')) subVisible++;
          }
        }
        if (fireOnly && subItems > 0 && subVisible === 0) {
          subsections[k].classList.add('il-section-empty');
        } else {
          subsections[k].classList.remove('il-section-empty');
        }
      }

    });

    // Update count display
    if (fireOnly) {
      countEl.textContent = totalVisible + ' of ' + totalAll + ' links shown';
      countEl.classList.add('il-count-active');
    } else {
      countEl.textContent = totalAll + ' links';
      countEl.classList.remove('il-count-active');
    }

    toolbar.classList.toggle('il-fire-active', fireOnly);
  }

  fireCheckbox.addEventListener('change', function () {
    applyFilter();
    // Track toggle usage in PostHog
    if (typeof posthog !== 'undefined') {
      posthog.capture('il_filter_toggled', {
        filter_state: fireCheckbox.checked ? 'top_picks_only' : 'show_all'
      });
    }
  });

  // ── Sync state with URL query parameter and sessionStorage ─────────
  function updateUrl(fireOnly) {
    var url = new URL(window.location);
    if (fireOnly) {
      url.searchParams.set('top', '');
    } else {
      url.searchParams.delete('top');
    }
    history.replaceState(null, '', url);
  }

  // Initialise: ?top query param takes priority, then sessionStorage
  var params = new URLSearchParams(window.location.search);
  if (params.has('top')) {
    fireCheckbox.checked = true;
  } else {
    try {
      if (sessionStorage.getItem('il-fire-only') === 'true') {
        fireCheckbox.checked = true;
      }
    } catch (e) {}
  }

  fireCheckbox.addEventListener('change', function () {
    try { sessionStorage.setItem('il-fire-only', fireCheckbox.checked); } catch (e) {}
    updateUrl(fireCheckbox.checked);
  });

  // ── Track outbound link clicks ────────────────────────────────────
  linkSections.forEach(function (section) {
    function trackLinkClick(e) {
      // 'click' covers the primary button; 'auxclick' also fires for the
      // right button, so only the middle button counts there.
      if (e.type === 'auxclick' && e.button !== 1) return;
      var link = e.target.closest('a');
      if (!link || !link.href) return;
      // Only track external links
      if (link.hostname === window.location.hostname) return;
      if (typeof posthog !== 'undefined') {
        var sectionTitle = section.querySelector('h2');
        posthog.capture('il_link_clicked', {
          link_url: link.href,
          link_text: link.textContent.trim().substring(0, 100),
          section: sectionTitle ? sectionTitle.textContent.trim() : 'unknown',
          click_type: e.type === 'auxclick' ? 'middle' : 'primary'
        });
      }
    }
    section.addEventListener('click', trackLinkClick);
    section.addEventListener('auxclick', trackLinkClick);
  });

  // Apply filter on load and sync URL to match initial state
  applyFilter();
  updateUrl(fireCheckbox.checked);

  // Track IL page view with filter state
  if (typeof posthog !== 'undefined') {
    posthog.capture('il_page_viewed', {
      filter_active: fireCheckbox.checked
    });
  }
})();
