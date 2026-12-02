
/**
 * PrePortal — Runtime Configuration
 * Custom CSS, JavaScript, head HTML and advertisement placements.
 *
 * Advertisement rendering:
 * - Each ad unit runs in its own sandboxed iframe.
 * - Provider scripts are executed inside that iframe.
 * - Provider globals such as atOptions cannot conflict between ad units.
 * - Responsive scaling is applied to fixed-size banner creatives.
 *
 * File: data/runtime.js
 */

window.PREPORTAL_RUNTIME = {

  /* -------------------------------------------------------
     CUSTOM APPEARANCE
  ------------------------------------------------------- */

  customCss: '',

  /*
   * The ad renderer below uses the existing customJs hook
   * in assets/js/core.js. Do not remove this code.
   */
  customJs: '(' + function () {

    'use strict';

    var runtime = window.PREPORTAL_RUNTIME;

    if (!runtime || !runtime.ads || !runtime.ads.enabled) {
      return;
    }

    var ads = runtime.ads;
    var slots = Array.isArray(ads.slots) ? ads.slots : [];

    /* -----------------------------------------------------
       HELPERS
    ----------------------------------------------------- */

    function getAdsForSlot(slotName) {
      return slots.filter(function (ad) {
        return ad &&
          ad.enabled !== false &&
          ad.slot === slotName &&
          (
            (typeof ad.code === 'string' && ad.code.trim()) ||
            (Array.isArray(ad.scripts) && ad.scripts.length)
          );
      });
    }

    function makeAdHtml(ad) {

      var html = '';

      /*
       * Provider HTML code.
       * Script elements are intentionally executed inside
       * the isolated iframe, not in the main website.
       */
      if (ad.code) {
        html += String(ad.code);
      }

      /*
       * Also supports direct script URLs and legacy
       * complete script-tag snippets.
       */
      if (Array.isArray(ad.scripts)) {

        ad.scripts.forEach(function (item) {

          var value = String(item || '').trim();

          if (!value) return;

          if (/<script[\s>]/i.test(value)) {

            html += '\n' + value;

          } else if (/^(https?:)?\/\//i.test(value)) {

            html +=
              '<script async src="' +
              value.replace(/&/g, '&amp;').replace(/"/g, '&quot;') +
              '"><\/script>';

          }

        });

      }

      return html;
    }

    function createFrameDocument(ad) {

      var content = makeAdHtml(ad);

      return [
        '<!doctype html>',
        '<html>',
        '<head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        '<style>',
        'html,body{',
        'margin:0;',
        'padding:0;',
        'width:100%;',
        'height:100%;',
        'min-height:0;',
        'overflow:hidden;',
        'background:transparent;',
        '}',
        'body{',
        'display:flex;',
        'justify-content:center;',
        'align-items:flex-start;',
        '}',
        'img{max-width:100%;height:auto;}',
        '</style>',
        '</head>',
        '<body>',
        content,
        '</body>',
        '</html>'
      ].join('');
    }

    /* -----------------------------------------------------
       RESPONSIVE AD FRAME
    ----------------------------------------------------- */

    function resizeAdFrame(item, frame, width, height) {

      var available = item.clientWidth || width;

      var scale = Math.min(1, available / width);

      if (!isFinite(scale) || scale <= 0) {
        scale = 1;
      }

      frame.style.width = width + 'px';
      frame.style.height = height + 'px';

      frame.style.transform =
        'scale(' + scale + ')';

      frame.style.transformOrigin =
        'top center';

      item.style.height =
        Math.ceil(height * scale) + 'px';

      item.style.width = '100%';
      item.style.overflow = 'hidden';
      item.style.position = 'relative';
    }

    /* -----------------------------------------------------
       RENDER ONE AD PLACEMENT
    ----------------------------------------------------- */

    function renderSlot(slotElement) {

      if (!slotElement) return;

      if (slotElement.getAttribute('data-pp-ad-ready') === '1') {
        return;
      }

      var slotName = slotElement.getAttribute('data-ad');

      if (!slotName) return;

      var list = getAdsForSlot(slotName);

      if (!list.length) {
        slotElement.hidden = true;
        return;
      }

      var existingLabel =
        slotElement.querySelector('.ad-slot__label');

      var labelText =
        existingLabel && existingLabel.textContent
          ? existingLabel.textContent
          : 'Advertisement';

      slotElement.innerHTML = '';
      slotElement.hidden = false;

      var label = document.createElement('span');

      label.className = 'ad-slot__label';
      label.textContent = labelText;

      slotElement.appendChild(label);

      list.forEach(function (ad) {

        var width = parseInt(ad.width, 10) || 300;
        var height = parseInt(ad.height, 10) || 250;

        width = Math.max(1, Math.min(width, 1200));
        height = Math.max(1, Math.min(height, 1200));

        var item = document.createElement('div');

        item.className = 'ad-slot__item';

        item.setAttribute(
          'data-ad-id',
          String(ad.id || slotName)
        );

        item.style.width = '100%';
        item.style.maxWidth = width + 'px';
        item.style.margin = '0 auto';
        item.style.overflow = 'hidden';
        item.style.position = 'relative';

        var frame = document.createElement('iframe');

        frame.className = 'ad-slot__frame';

        frame.title = ad.name
          ? String(ad.name)
          : 'Advertisement';

        frame.width = String(width);
        frame.height = String(height);

        frame.loading =
          slotName === 'header' ? 'eager' : 'lazy';

        frame.referrerPolicy =
          'strict-origin-when-cross-origin';

        frame.setAttribute(
          'sandbox',
          'allow-scripts allow-popups allow-popups-to-escape-sandbox'
        );

        frame.setAttribute('scrolling', 'no');

        frame.style.display = 'block';
        frame.style.border = '0';
        frame.style.margin = '0 auto';
        frame.style.padding = '0';
        frame.style.maxWidth = 'none';

        item.appendChild(frame);
        slotElement.appendChild(item);

        resizeAdFrame(item, frame, width, height);

        /*
         * srcdoc executes the provider snippet inside
         * this ad's isolated browsing context.
         */
        frame.srcdoc = createFrameDocument(ad);

        window.addEventListener('resize', function () {
          resizeAdFrame(item, frame, width, height);
        });

        if (window.ResizeObserver) {

          var observer = new ResizeObserver(function () {
            resizeAdFrame(item, frame, width, height);
          });

          observer.observe(item);

        }

      });

      slotElement.setAttribute('data-pp-ad-ready', '1');
    }

    /* -----------------------------------------------------
       SIDEBAR PLACEMENT
    ----------------------------------------------------- */

    function ensureSidebarSlot() {

      var sidebar = document.querySelector('.sidebar');

      if (!sidebar) return;

      var existing = sidebar.querySelector('[data-ad="sidebar"]');

      if (existing) return;

      var sidebarAds = getAdsForSlot('sidebar');

      if (!sidebarAds.length) return;

      var slot = document.createElement('div');

      slot.className = 'ad-slot ad-slot--sidebar';
      slot.setAttribute('data-ad', 'sidebar');
      slot.hidden = true;

      /*
       * Place the ad after the author panel when possible.
       */
      var firstPanel = sidebar.querySelector('.panel');

      if (firstPanel && firstPanel.parentNode === sidebar) {

        firstPanel.insertAdjacentElement('afterend', slot);

      } else {

        sidebar.insertBefore(slot, sidebar.firstChild);

      }

    }

    /* -----------------------------------------------------
       INLINE ARTICLE PLACEMENT
    ----------------------------------------------------- */

    function positionInlineAd() {

      var inlineAds = getAdsForSlot('inline');

      if (!inlineAds.length) return;

      var slot = document.querySelector('[data-ad="inline"]');

      var articleBody = document.querySelector('#articleBody');

      if (!slot || !articleBody) return;

      if (slot.parentNode === articleBody) return;

      var paragraphs = articleBody.querySelectorAll('p');

      /*
       * Prefer after the third paragraph.
       * If the article is shorter, put it after the body.
       */
      if (paragraphs.length >= 3) {

        paragraphs[2].insertAdjacentElement('afterend', slot);

      } else {

        articleBody.appendChild(slot);

      }

    }

    /* -----------------------------------------------------
       SCAN AND RENDER ALL PLACEMENTS
    ----------------------------------------------------- */

    function renderAll() {

      ensureSidebarSlot();

      positionInlineAd();

      var allSlots =
        document.querySelectorAll('[data-ad]');

      Array.prototype.forEach.call(allSlots, function (slot) {

        renderSlot(slot);

      });

    }

    /*
     * First attempt.
     */
    renderAll();

    /*
     * Post content and sidebar can be rendered asynchronously.
     * Observe DOM changes so newly-created ad placements
     * are picked up automatically.
     */
    if (document.body && window.MutationObserver) {

      var scheduled = false;

      var observer = new MutationObserver(function () {

        if (scheduled) return;

        scheduled = true;

        window.requestAnimationFrame(function () {

          scheduled = false;

          renderAll();

        });

      });

      observer.observe(document.body, {
        childList: true,
        subtree: true
      });

    }

  }.toString() + ')();',

  headHtml: '',

  /* -------------------------------------------------------
     ADVERTISEMENT CONFIGURATION
  ------------------------------------------------------- */

  ads: {

    enabled: true,

    slots: [

      /* ================================================
         HEADER — 728 × 90
      ================================================ */

      {
        id: 'preportal-header-728x90',
        slot: 'header',
        name: 'Header Banner 728x90',

        enabled: true,

        width: 728,
        height: 90,

        code:
          '<script>' +
          'var atOptions = {' +
          'key: "1aeae366a25dbfe1426cf1ba8ae1ddae",' +
          'format: "iframe",' +
          'height: 90,' +
          'width: 728,' +
          'params: {}' +
          '};' +
          '<\/script>' +

          '<script data-cfasync="false" ' +
          'src="https://bellnewyork.org/22/1aeae366a25dbfe1426cf1ba8ae1ddae">' +
          '<\/script>',

        scripts: []
      },

      /* ================================================
         SIDEBAR — 300 × 250
      ================================================ */

      {
        id: 'preportal-sidebar-300x250',
        slot: 'sidebar',
        name: 'Sidebar Banner 300x250',

        enabled: true,

        width: 300,
        height: 250,

        code:
          '<script>' +
          'var atOptions = {' +
          'key: "15221ef20f3629e3c4b54c19831dea5b",' +
          'format: "iframe",' +
          'height: 250,' +
          'width: 300,' +
          'params: {}' +
          '};' +
          '<\/script>' +

          '<script data-cfasync="false" ' +
          'src="https://bellnewyork.org/22/15221ef20f3629e3c4b54c19831dea5b">' +
          '<\/script>',

        scripts: []
      },

      /* ================================================
         INLINE ARTICLE — DISABLED
         A separate provider key is required.
      ================================================ */

      {
        id: 'preportal-inline-article',
        slot: 'inline',
        name: 'In Article Banner',

        enabled: false,

        width: 300,
        height: 250,

        code: '',

        scripts: []
      },

      /* ================================================
         FOOTER — 468 × 60
      ================================================ */

      {
        id: 'preportal-footer-468x60',
        slot: 'footer',
        name: 'Footer Banner 468x60',

        enabled: true,

        width: 468,
        height: 60,

        code:
          '<script>' +
          'var atOptions = {' +
          'key: "dc4ecb854080886d24921a596e668979",' +
          'format: "iframe",' +
          'height: 60,' +
          'width: 468,' +
          'params: {}' +
          '};' +
          '<\/script>' +

          '<script data-cfasync="false" ' +
          'src="https://bellnewyork.org/22/dc4ecb854080886d24921a596e668979">' +
          '<\/script>',

        scripts: []
      }

    ]

  }

};
