/* =====================================================================
   PrePortal — çekirdek (core)
   Statik ama dinamik: tüm içerik p/, users/, category/ klasörlerindeki
   JS dosyalarından okunur. Sunucu gerekmez, GitHub Pages'te çalışır.
   Arayüz metinleri: lang/<code>.json (bkz. assets/js/i18n.js)
   ===================================================================== */
(function () {
  'use strict';

  var CFG = window.PREPORTAL_CONFIG || {};

  /* kategori dosyasında icon alanı boşsa kullanılan ad */
  var DEFAULT_ICON = (CFG.defaultCategoryIcon || 'folder');

  /* ---------- çeviri kısayolu ---------- */
  function T(key, vars) {
    return window.PP_I18N ? window.PP_I18N.t(key, vars) : key;
  }
  function langCode() {
    return window.PP_I18N ? window.PP_I18N.meta().intl || window.PP_I18N.current() : 'en';
  }

  /* Arayüzde görünen kategorilerin dili: bölge kodları da temel koda indirilir
     ('tr-TR' → 'tr'); çeviri sözlükleri anahtarları temel kodla tutar. */
  function uiLang() {
    var code = (window.PP_I18N && window.PP_I18N.current()) || CFG.defaultLang || 'en';
    return String(code).toLowerCase().split('-')[0];
  }

  /** { en: '…', tr: '…' } gibi çok dilli bir alandan geçerli dilin değerini seçer. */
  function pickLang(map) {
    if (!map || typeof map !== 'object') return '';
    var lang = uiLang();
    var first = function (v) { return typeof v === 'string' ? v.trim() : ''; };
    if (first(map[lang])) return first(map[lang]);
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i]).toLowerCase().split('-')[0] !== lang) continue;
      if (first(map[keys[i]])) return first(map[keys[i]]);
    }
    return '';
  }

  /* ---------- depo (registry) ---------- */
  var Store = {
    posts: Object.create(null),
    users: Object.create(null),
    categories: Object.create(null),
    _postList: [],
    _ready: false
  };

  function normPost(p) {
    if (!p || !p.slug) return null;
    var out = Object.assign({}, p);
    out.slug = String(p.slug);
    out.title = p.title || T('common.untitled');
    out.excerpt = p.excerpt || '';
    out.content = p.content || '';
    out.category = p.category || p.categorySlug || 'general';
    out.tags = Array.isArray(p.tags) ? p.tags : (p.tags ? String(p.tags).split(',') : []);
    out.author = p.author || p.authorSlug || 'preportal';
    out.date = p.date || new Date().toISOString();
    out.updated = p.updated || out.date;
    out.cover = p.cover || p.image || '';
    out.featured = !!p.featured;
    out.views = Number(p.views || 0);
    out.downloads = p.downloads || [];
    out.version = p.version || '';
    out.size = p.size || '';
    out.platform = p.platform || '';
    out.rating = p.rating == null ? null : Number(p.rating);
    return out;
  }

  function normUser(u) {
    if (!u || !u.slug) return null;
    return Object.assign({ name: u.slug, role: '', avatar: '', bio: '', links: {} }, u);
  }

  function normCategory(c) {
    if (!c || !c.slug) return null;
    var out = Object.assign({ name: c.slug, description: '', icon: DEFAULT_ICON }, c);
    out.slug = String(c.slug);
    out.parent = c.parent ? String(c.parent) : '';
    out.order = Number(c.order || 0) || 0;
    /* ikon: kategori dosyasındaki değer TEK kaynaktır.
       Boşluk/bozuk değer gelirse varsayılana düşülür; eski dosyalardaki
       "folder" gibi adlar icons.js takma adlarıyla yeni ikonlara çözülür. */
    out.icon = String(c.icon == null ? '' : c.icon).trim() || DEFAULT_ICON;
    /* dile göre ad/açıklama: { en: '…', tr: '…' } (admin panelinden) */
    out.names = (c.names && typeof c.names === 'object' && !Array.isArray(c.names)) ? c.names : {};
    out.descriptions = (c.descriptions && typeof c.descriptions === 'object' && !Array.isArray(c.descriptions)) ? c.descriptions : {};
    /* Katalog sayfası: HER kategori catalog.html?cat=<slug> adresinde çalışır.
       catalog: {...} bloğu artık zorunlu değil — varsa başlık/açıklama metnini
       kendisi belirler; yoksa kategori adı ve açıklaması kullanılır.
       (Eskiden bu blok yoksa sekme çıkmıyordu: yeni eklenen kategori menüde
       görünmüyordu.) */
    out.catalog = (c.catalog && typeof c.catalog === 'object' && !Array.isArray(c.catalog)) ? c.catalog : {};
    /* kategorinin tek adresi: her kategori için ayrı HTML dosyası YOK */
    out.path = 'catalog.html?cat=' + encodeURIComponent(out.slug);
    return out;
  }

  window.PREPORTAL_POST = {
    register: function (p) {
      var n = normPost(p);
      if (!n) return;
      Store.posts[n.slug] = n;
      if (Store._postList.indexOf(n.slug) === -1) Store._postList.push(n.slug);
    }
  };
  window.PREPORTAL_USER = {
    register: function (u) {
      var n = normUser(u);
      if (n) Store.users[n.slug] = n;
    }
  };
  window.PREPORTAL_CATEGORY = {
    register: function (c) {
      var n = normCategory(c);
      if (n) Store.categories[n.slug] = n;
    }
  };

  /* ---------- yardımcılar ---------- */
  function base() {
    var u = CFG.siteUrl || './';
    return u.charAt(u.length - 1) === '/' ? u : u + '/';
  }

  function loadScript(src) {
    return new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = function () { resolve(true); };
      s.onerror = function () { resolve(false); };
      document.head.appendChild(s);
    });
  }

  /* ---------- içerik listeleri ----------
   * Tamamı tarayıcıda, sunucusuz. Öncelik:
   *   1. PrePortalEngine (assets/js/engine.js) — p/ klasörünü kendi keşfeder
   *   2. p/index.js → window.PREPORTAL_POSTS (yazı listesi)
   * Kategori ve yazarlar sabit klasörlerdir; motor category/ ve users/
   * dosyalarını kendi listeler.
   * Elle dizin güncellemek GEREKMEZ.
   */
  function engine() {
    return window.PrePortalEngine || null;
  }

  function manifestList(name) {
    var eng = engine();
    if (name === 'posts') {
      if (eng && eng.isReady && eng.isReady()) {
        var slugs = eng.slugs();
        if (Array.isArray(slugs)) return slugs;
      }
      return window.PREPORTAL_POSTS || [];
    }
    if (eng && eng.dirList) {
      var list = eng.dirList(name);
      if (list && list.length) return list;
    }
    return [];
  }

  function loadList(name, dir) {
    var ids = manifestList(name);
    var jobs = ids.map(function (id) { return loadScript(dir + '/' + id + '.js'); });
    return Promise.all(jobs);
  }

  async function loadAll() {
    if (Store._ready) return Store;
    Store._ready = true;

    /* Adreste ?slug= varsa (yazı sayfası) o yazı DOĞRUDAN yüklenir.
       Keşif GitHub API'ye bağlı: API sınırına takılırsa (saatte 60 istek,
       Google'ın tarayıcısı buna kolayca takılır) yazı "bulunamadı"
       görünüyordu. Dosya adı doğrulanır: yalnızca p/<slug>.js yüklenir. */
    var direct = String(param('slug') || param('p') || '');
    var directJob = /^[\w.-]{1,120}$/.test(direct) && direct.charAt(0) !== '.'
      ? loadScript((CFG.postsDir || 'p') + '/' + direct + '.js')
      : Promise.resolve();

    /* kategoriler ve yazarlar önce gelir: yazılar onları adıyla gösterir */
    await Promise.all([
      loadList('categories', CFG.categoryDir || 'category'),
      loadList('users', CFG.usersDir || 'users'),
      directJob
    ]);

    /* yazılar: içerik motoru hazırsa listeyi o verir (keşif + önbellek) */
    var eng = engine();
    if (eng && eng.ready) {
      try { await eng.ready(); } catch (e) { /* yedek listelere düşülür */ }
    }
    await loadList('posts', CFG.postsDir || 'p');

    /* motor listesini core'un kayıt defteriyle eşitle (teşhis için) */
    var eng2 = engine();
    if (eng2 && eng2.syncFromCore) { try { eng2.syncFromCore(); } catch (e) { /* yoksay */ } }
    return Store;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function stripTags(html) {
    var d = document.createElement('div');
    d.innerHTML = String(html || '');
    return (d.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function truncate(str, n) {
    str = String(str || '');
    if (str.length <= n) return str;
    return str.slice(0, n - 1).replace(/\s+\S*$/, '') + '…';
  }

  function slugify(str) {
    var map = {
      'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u',
      'Ç': 'c', 'Ğ': 'g', 'İ': 'i', 'Ö': 'o', 'Ş': 's', 'Ü': 'u',
      'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ж': 'zh', 'з': 'z',
      'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p',
      'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'c', 'ч': 'ch',
      'ш': 'sh', 'щ': 'sch', 'ы': 'y', 'э': 'e', 'ю': 'yu', 'я': 'ya', 'ё': 'e', 'ъ': '', 'ь': ''
    };
    return String(str || '').toLowerCase().replace(/[çğıöşüÇĞİÖŞÜа-яё]/g, function (c) { return map[c] || c; })
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'post';
  }

  function dateObj(d) { return d instanceof Date ? d : new Date(d); }

  function formatDate(d, opts) {
    if (window.PP_I18N) return window.PP_I18N.formatDate(d, opts);
    var date = dateObj(d);
    return isNaN(date) ? '' : date.toLocaleDateString();
  }

  function formatTime(d) {
    return (window.PP_I18N && window.PP_I18N.formatTime) ? window.PP_I18N.formatTime(d) : new Date(d).toLocaleTimeString();
  }

  function formatDateTime(d) {
    return (window.PP_I18N && window.PP_I18N.formatDateTime) ? window.PP_I18N.formatDateTime(d) : new Date(d).toLocaleString();
  }

  function relTime(d) {
    var date = dateObj(d);
    if (isNaN(date)) return '';
    try {
      var rtf = new Intl.RelativeTimeFormat(langCode(), { numeric: 'auto' });
      var diff = (date.getTime() - Date.now()) / 1000;
      var abs = Math.abs(diff);
      if (abs < 60) return rtf.format(Math.round(diff), 'second');
      if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
      if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
      if (abs < 2592000) return rtf.format(Math.round(diff / 86400), 'day');
      if (abs < 31536000) return rtf.format(Math.round(diff / 2592000), 'month');
      return rtf.format(Math.round(diff / 31536000), 'year');
    } catch (e) { return formatDate(date); }
  }

  function readingTime(html) {
    var words = stripTags(html).split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.round(words / 200));
  }

  function num(n) {
    if (window.PP_I18N) return window.PP_I18N.formatNumber(n);
    return String(Number(n) || 0);
  }

  /** Kategorinin TEK adresi: catalog.html?cat=<slug>
   *  (kategori başına ayrı HTML dosyası yok — kategori category/<slug>.js'de tanımlı) */
  function catPath(slug) {
    return 'catalog.html?cat=' + encodeURIComponent(String(slug || ''));
  }

  function param(name) {
    return new URLSearchParams(location.search).get(name);
  }

  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* ---------- içerik sorguları ---------- */
  function allPosts() {
    var list = Object.keys(Store.posts).map(function (k) { return Store.posts[k]; });
    list.sort(function (a, b) { return dateObj(b.date) - dateObj(a.date); });
    return list;
  }

  function publishedPosts() {
    return allPosts().filter(function (p) { return p.status !== 'draft'; });
  }

  function postsByCategory(slug) {
    return publishedPosts().filter(function (p) { return p.category === slug; });
  }

  function postsByAuthor(slug) {
    return publishedPosts().filter(function (p) { return p.author === slug; });
  }

  /** Localised name/description for a category slug, from lang/<code>.json (categoryNames.<slug>) */
  function categoryLabel(slug, field) {
    var dict = (window.PP_I18N && window.PP_I18N.dict) ? window.PP_I18N.dict() : null;
    var entry = dict && dict.categoryNames ? dict.categoryNames[slug] : null;
    if (entry && entry[field]) return entry[field];
    return '';
  }

  /**
   * Kategorinin GÖRÜNEN kaydı: ad ve açıklama her zaman geçerli dile çevrilir.
   * Sıra: 1) category/<slug>.js → names/descriptions
   *        2) lang/<code>.json → categoryNames.<slug>
   *        3) dosyadaki varsayılan (İngilizce) ad/açıklama
   * Menü, altbilgi, kartlar ve sayfa başlıkları buradan beslenir; ham kayıt
   * (Store.categories) yalnızca dosyadaki değerleri taşır.
   */
  function getCategory(slug) {
    var raw = Store.categories[slug] || { slug: slug, name: slug.charAt(0).toUpperCase() + slug.slice(1), description: '', icon: DEFAULT_ICON };
    var out = Object.assign({}, raw);
    var name = pickLang(raw.names) || categoryLabel(slug, 'name');
    var desc = pickLang(raw.descriptions) || categoryLabel(slug, 'description');
    if (name) out.name = name;
    if (desc) out.description = desc;
    return out;
  }

  function getUser(slug) {
    return Store.users[slug] || { slug: slug, name: slug, role: '', avatar: '', bio: '', links: {} };
  }

  function categoriesWithCount() {
    var map = Object.create(null);
    publishedPosts().forEach(function (p) {
      map[p.category] = (map[p.category] || 0) + 1;
    });
    Object.keys(Store.categories).forEach(function (k) { if (!(k in map)) map[k] = 0; });
    var list = Object.keys(map).map(function (k) {
      var c = Object.assign({}, getCategory(k));
      c.count = map[k];
      c.parent = (Store.categories[k] && Store.categories[k].parent) || '';
      c.order = (Store.categories[k] && Store.categories[k].order) || 0;
      return c;
    });
    /* alt kategoriler: üst kategoride toplam yazı sayısı */
    list.forEach(function (c) {
      c.total = c.count + list.filter(function (x) { return x.parent === c.slug; })
        .reduce(function (a, x) { return a + x.count; }, 0);
    });
    list.sort(function (a, b) {
      if (a.order !== b.order) return a.order - b.order;
      return b.total - a.total;
    });
    return list;
  }

  /** Bir kategorinin alt kategorileri */
  function childCategories(slug) {
    return categoriesWithCount().filter(function (c) { return c.parent === slug; });
  }

  /** Kategori + tüm alt kategorilerinin slug listesi */
  function descendantSlugs(slug) {
    var out = [], queue = slug ? [String(slug)] : [];
    while (queue.length) {
      var cur = queue.shift();
      if (!cur || out.indexOf(cur) !== -1) continue;
      out.push(cur);
      Object.keys(Store.categories).forEach(function (k) {
        var c = Store.categories[k];
        if (c && c.parent === cur && out.indexOf(k) === -1 && queue.indexOf(k) === -1) queue.push(k);
      });
    }
    return out;
  }

  /**
   * Kategori ağacı: üst kategoriler ve children dizileri.
   * Üst kaydı olmayan ya da döngü oluşturan kayıtlar üst düzey sayılır.
   */
  function categoryTree() {
    var list = categoriesWithCount();
    var bySlug = Object.create(null);
    list.forEach(function (c) { bySlug[c.slug] = c; c.children = []; });

    function cyclic(c) {
      var seen = Object.create(null), cur = c;
      while (cur && cur.parent && bySlug[cur.parent] && cur.parent !== cur.slug) {
        if (seen[cur.slug]) return true;
        seen[cur.slug] = 1;
        cur = bySlug[cur.parent];
      }
      return false;
    }

    var roots = [];
    list.forEach(function (c) {
      var parent = (c.parent && c.parent !== c.slug) ? bySlug[c.parent] : null;
      if (parent && !cyclic(c)) parent.children.push(c);
      else roots.push(c);
    });
    roots.forEach(function (r) {
      r.children.sort(function (a, b) {
        if (a.order !== b.order) return a.order - b.order;
        if (b.count !== a.count) return b.count - a.count;
        return String(a.name).localeCompare(String(b.name));
      });
    });
    return roots;
  }

  /** Bir kategori ve alt kategorilerindeki yazılar */
  function postsInCategoryTree(slug) {
    var set = descendantSlugs(slug);
    return publishedPosts().filter(function (p) { return set.indexOf(p.category) !== -1; });
  }

  function allTags() {
    var map = Object.create(null);
    publishedPosts().forEach(function (p) {
      p.tags.forEach(function (t) {
        t = String(t).trim();
        if (!t) return;
        map[t] = (map[t] || 0) + 1;
      });
    });
    return Object.keys(map).map(function (t) { return { tag: t, count: map[t] }; })
      .sort(function (a, b) { return b.count - a.count; });
  }

  /* ---------- arama ---------- */
  /* Ascii katlama: "İndir" ~ "indir", "офис" ~ "ofis" (kiril benzerleri dahil) */
  var FOLD_MAP = { 'ı': 'i', 'İ': 'i', 'ş': 's', 'Ş': 's', 'ğ': 'g', 'Ğ': 'g', 'ü': 'u', 'Ü': 'u', 'ö': 'o', 'Ö': 'o', 'ç': 'c', 'Ç': 'c', 'â': 'a', 'î': 'i', 'û': 'u', 'ё': 'e', 'й': 'i', 'ц': 'c', 'у': 'u', 'к': 'k', 'е': 'e', 'н': 'n', 'г': 'g', 'ш': 's', 'щ': 's', 'з': 'z', 'х': 'h', 'ъ': '', 'ф': 'f', 'ы': 'i', 'в': 'v', 'а': 'a', 'п': 'p', 'р': 'r', 'о': 'o', 'л': 'l', 'д': 'd', 'ж': 'j', 'э': 'e', 'я': 'a', 'ч': 'c', 'с': 's', 'м': 'm', 'и': 'i', 'т': 't', 'ь': '', 'б': 'b', 'ю': 'u' };

  function fold(str) {
    str = String(str == null ? '' : str);
    try { str = str.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { }
    var out = '';
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      out += (ch in FOLD_MAP) ? FOLD_MAP[ch] : ch;
    }
    return out.toLowerCase().replace(/\s+/g, ' ').trim();
  }

  /* Kelime önekleri: "ku" → "kur", "kura"… (yazarken öneri için) */
  function prefixes(word, max) {
    var set = [];
    var n = Math.min(word.length, max || 3);
    for (var i = 2; i <= n; i++) set.push(word.slice(0, i));
    return set;
  }

  /** Bir kategorinin üst kategorileri (alt kategori desteği) */
  function ancestorsOf(slug) {
    var out = [], seen = {}, cur = Store.categories[slug];
    while (cur && cur.parent && !seen[cur.parent]) {
      seen[cur.parent] = 1;
      out.push(fold(cur.parent));
      var nm = getCategory(cur.parent).name;
      if (nm) out.push(fold(nm));
      cur = Store.categories[cur.parent];
    }
    return out.filter(Boolean);
  }

  /* Yayında olan yazıların arama dizini (bir kez kurulur) */
  var INDEX = null, INDEX_LANG = '';
  function indexBuild() {
    var lang = (window.PP_I18N && window.PP_I18N.current()) || '';
    if (INDEX && INDEX_LANG === lang) return INDEX;
    INDEX = publishedPosts().map(function (p) {
      var cat = getCategory(p.category);
      var author = getUser(p.author);
      var keys = postKeywords(p);
      var body = stripTags(p.content || '');
      return {
        post: p,
        title: fold(p.title),
        excerpt: fold(p.excerpt || ''),
        body: fold(body),
        tags: fold((p.tags || []).join(' ')),
        cat: fold(cat.name + (cat.parent ? ' ' + (getCategory(cat.parent).name || '') : '')),
        author: fold(author.name),
        kw: fold(keys.join(' ')),
        kwList: keys.map(fold),
        ancestors: ancestorsOf(p.category)
      };
    });
    INDEX_LANG = lang;
    return INDEX;
  }
  function searchIndexReset() { INDEX = null; }

  /* Her terim için ağırlıklı puan; kelime öneki de eşleşir ("ku" → "kurmak") */
  function searchScore(entry, terms) {
    var score = 0;
    for (var i = 0; i < terms.length; i++) {
      var t = terms[i];
      var hit = 0;
      if (entry.title.indexOf(t) === 0) hit += 60;
      else if ((' ' + entry.title).indexOf(' ' + t) !== -1) hit += 42;
      else if (entry.title.indexOf(t) !== -1) hit += 26;

      if (entry.kwList.some(function (k) { return k.indexOf(t) === 0 || (' ' + k).indexOf(' ' + t) !== -1; })) hit += 24;
      if ((' ' + entry.tags).indexOf(' ' + t) !== -1) hit += 14;
      if ((' ' + entry.cat).indexOf(' ' + t) !== -1) hit += 10;
      if (entry.ancestors.indexOf(t) !== -1) hit += 9;
      if (entry.excerpt.indexOf(t) !== -1) hit += 8;
      if (entry.body.indexOf(t) !== -1) hit += 4;
      if ((' ' + entry.author).indexOf(' ' + t) !== -1) hit += 3;

      /* kelime öneki: "kurm" → "kurmak" */
      if (!hit && t.length >= 3) {
        var pre = t.slice(0, 3);
        if ((' ' + entry.title).indexOf(' ' + pre) !== -1) hit += 9;
        else if (entry.kwList.some(function (k) { return k.indexOf(pre) !== -1; })) hit += 6;
        else if (entry.body.indexOf(t) !== -1) hit += 2;
      }
      score += hit;
    }
    return score;
  }

  function searchPosts(q) {
    var raw = String(q || '').trim();
    if (!raw) return publishedPosts();
    var terms = fold(raw).split(' ').filter(Boolean);
    if (!terms.length) return publishedPosts();
    var idx = indexBuild();
    var scored = [];
    for (var i = 0; i < idx.length; i++) {
      var s = searchScore(idx[i], terms);
      if (s > 0) scored.push({ post: idx[i].post, s: s });
    }
    scored.sort(function (a, b) { return b.s - a.s || dateObj(b.post.date) - dateObj(a.post.date); });
    return scored.map(function (x) { return x.post; });
  }

  /* ---------- anahtar kelimeler (gizli, SEO) ---------- */
  /* post.keywords: dizi veya virgülle ayrılmış metin — sayfada HİÇ gösterilmez */
  function postKeywords(post) {
    if (!post) return [];
    var raw = post.keywords;
    if (!raw) return [];
    var arr = Array.isArray(raw) ? raw : String(raw).split(/\r?\n|,/);
    var seen = {}, out = [];
    arr.forEach(function (k) {
      k = String(k || '').replace(/\s+/g, ' ').trim();
      if (!k) return;
      var key = fold(k);
      if (!key || seen[key]) return;
      seen[key] = 1;
      out.push(k);
    });
    return out;
  }

  /* SEO: <meta name="keywords"> + Article şemasına keywords */
  function applySeoKeywords(post) {
    var keys = postKeywords(post);
    var head = document.head;
    var meta = head.querySelector('meta[name="keywords"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'keywords');
      head.appendChild(meta);
    }
    if (keys.length) meta.setAttribute('content', keys.slice(0, 120).join(', '));
    else meta.parentNode && meta.parentNode.removeChild(meta);
    injectSchema(post, keys);
    if (post) applyPostMeta(post);
  }

  /* ---------- SEO: canonical + paylaşım etiketleri ---------- */
  function setHeadTag(selector, create, attr, value) {
    var el = document.head.querySelector(selector);
    if (value == null || value === '') {
      if (el) el.parentNode.removeChild(el);
      return null;
    }
    if (!el) {
      el = document.createElement(create.tag);
      Object.keys(create.attrs).forEach(function (k) { el.setAttribute(k, create.attrs[k]); });
      document.head.appendChild(el);
    }
    el.setAttribute(attr, value);
    return el;
  }

  function setMetaName(name, value) {
    return setHeadTag('meta[name="' + name + '"]', { tag: 'meta', attrs: { name: name } }, 'content', value);
  }

  function setMetaProp(prop, value) {
    return setHeadTag('meta[property="' + prop + '"]', { tag: 'meta', attrs: { property: prop } }, 'content', value);
  }

  /** Sayfanın tek "asıl adresi": Google aynı içeriği farklı adreslerde
   *  (?slug=x&utm=..., index.html ile /) ayrı sayfa saymasın. */
  function setCanonical(url) {
    setHeadTag('link[rel="canonical"]', { tag: 'link', attrs: { rel: 'canonical' } }, 'href', url);
    setMetaProp('og:url', url);
  }

  /** Varsayılan canonical: sayfa adı + yalnızca içeriği belirleyen parametreler */
  function defaultCanonical() {
    var file = location.pathname.split('/').pop() || '';
    if (file === 'index.html') file = '';
    var keep = ['slug', 'cat', 'u', 'tag'];
    var q = new URLSearchParams(location.search);
    var out = new URLSearchParams();
    keep.forEach(function (k) { if (q.get(k)) out.set(k, q.get(k)); });
    var qs = out.toString();
    return base() + file + (qs ? '?' + qs : '');
  }

  /** Yazı sayfası: başlık, açıklama, görsel ve canonical tek yerden */
  function applyPostMeta(post) {
    var site = base();
    var url = site + 'post.html?slug=' + encodeURIComponent(post.slug);
    var desc = truncate(String(post.excerpt || stripTags(post.content || '')).replace(/\s+/g, ' ').trim(), 155);
    var img = new URL(post.cover || CFG.logo || 'assets/img/logo-256.png', site).href;
    setCanonical(url);
    setMetaName('description', desc);
    setMetaName('robots', post.status === 'draft' ? 'noindex' : 'index, follow, max-image-preview:large');
    setMetaProp('og:type', 'article');
    setMetaProp('og:title', post.title);
    setMetaProp('og:description', desc);
    setMetaProp('og:image', img);
    setMetaProp('article:published_time', post.date);
    setMetaProp('article:modified_time', post.updated || post.date);
    setMetaName('twitter:card', post.cover ? 'summary_large_image' : 'summary');
    setMetaName('twitter:title', post.title);
    setMetaName('twitter:description', desc);
    setMetaName('twitter:image', img);
  }

  /** Bulunamayan yazı vb.: Google bu adresi dizine eklemesin */
  function setNoindex() {
    setMetaName('robots', 'noindex');
    setHeadTag('link[rel="canonical"]', { tag: 'link', attrs: { rel: 'canonical' } }, 'href', null);
  }

  /* Article + Breadcrumb JSON-LD (ana sayfa/arşiv için: Website) */
  function injectSchema(post, keys) {
    ['#pp-jsonld'].forEach(function (sel) {
      var el = document.querySelector(sel);
      if (el) el.parentNode.removeChild(el);
    });
    var site = base();
    var data;
    if (post) {
      var cat = getCategory(post.category);
      var author = getUser(post.author);
      data = {
        '@context': 'https://schema.org',
        '@graph': [{
          '@type': 'Article',
          headline: post.title,
          description: (post.excerpt || truncate(stripTags(post.content || ''), 155)),
          image: post.cover ? new URL(post.cover, site).href : new URL(CFG.logo || 'assets/img/logo-256.png', site).href,
          datePublished: post.date,
          dateModified: post.updated || post.date,
          author: { '@type': 'Person', name: author.name },
          publisher: { '@type': 'Organization', name: CFG.siteName || 'PrePortal', logo: { '@type': 'ImageObject', url: new URL(CFG.logo || 'assets/img/logo-256.png', site).href } },
          mainEntityOfPage: { '@type': 'WebPage', '@id': site + 'post.html?slug=' + encodeURIComponent(post.slug) },
          articleSection: cat.name,
          inLanguage: (window.PP_I18N && window.PP_I18N.current()) || CFG.defaultLang,
          keywords: keys.length ? keys : undefined,
          wordCount: stripTags(post.content || '').split(/\s+/).filter(Boolean).length
        }, {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: CFG.siteName || 'PrePortal', item: site },
            { '@type': 'ListItem', position: 2, name: cat.name, item: site + catPath(post.category) },
            { '@type': 'ListItem', position: 3, name: post.title }
          ]
        }]
      };
    } else {
      data = {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: CFG.siteName || 'PrePortal',
        url: site,
        description: CFG.description || '',
        inLanguage: (window.PP_I18N && window.PP_I18N.current()) || CFG.defaultLang,
        potentialAction: { '@type': 'SearchAction', target: site + 'blog.html?q={q}', 'query-input': 'required name=q' }
      };
    }
    var s = document.createElement('script');
    s.type = 'application/ld+json';
    s.id = 'pp-jsonld';
    s.textContent = JSON.stringify(data, null, 2);
    document.head.appendChild(s);
  }

  /* Full-site search manifest (built by the engine at runtime) — for SEO / external search */
  function searchManifest() {
    return publishedPosts().map(function (p) {
      var cat = getCategory(p.category);
      return {
        slug: p.slug,
        title: p.title,
        url: 'post.html?slug=' + encodeURIComponent(p.slug),
        category: p.category,
        categoryName: cat.name,
        excerpt: p.excerpt || truncate(stripTags(p.content || ''), 160),
        tags: p.tags || [],
        keywords: postKeywords(p),
        date: p.date
      };
    });
  }

  function relatedPosts(post, limit) {
    limit = limit || 3;
    var list = publishedPosts().filter(function (p) { return p.slug !== post.slug; });
    return list.map(function (p) {
      var score = 0;
      if (p.category === post.category) score += 3;
      post.tags.forEach(function (t) { if (p.tags.indexOf(t) !== -1) score += 2; });
      return { p: p, s: score };
    }).sort(function (a, b) { return b.s - a.s || dateObj(b.p.date) - dateObj(a.p.date); })
      .slice(0, limit).map(function (x) { return x.p; });
  }

  function adjacentPosts(post) {
    var list = publishedPosts();
    var i = list.findIndex(function (p) { return p.slug === post.slug; });
    return {
      prev: i > 0 ? list[i - 1] : null,
      next: i > -1 && i < list.length - 1 ? list[i + 1] : null
    };
  }

  /* ---------- dosya indirme (client-side) ---------- */
  function download(filename, text, mime) {
    var blob = new Blob([text], { type: (mime || 'text/javascript') + ';charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 800);
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* fallthrough */ }
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e2) { return false; }
  }

  /* ---------- bildirim ---------- */
  function toast(msg, type) {
    var host = qs('#toastHost');
    if (!host) {
      host = document.createElement('div');
      host.id = 'toastHost';
      host.className = 'toast-host';
      host.setAttribute('aria-live', 'polite');
      document.body.appendChild(host);
    }
    var el = document.createElement('div');
    el.className = 'toast toast--' + (type || 'info');
    el.innerHTML = '<span class="toast__dot"></span><span class="toast__msg"></span>';
    qs('.toast__msg', el).textContent = msg;
    host.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('is-in'); });
    setTimeout(function () {
      el.classList.remove('is-in');
      setTimeout(function () { el.remove(); }, 260);
    }, 3400);
  }

  /* ---------- tema ---------- */
  var Theme = {
    key: 'preportal:theme',
    get: function () {
      try { return localStorage.getItem(this.key) || (CFG.theme && CFG.theme.defaultMode) || 'dark'; }
      catch (e) { return 'dark'; }
    },
    resolved: function (mode) {
      mode = mode || this.get();
      if (mode === 'system') {
        return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
      }
      return mode === 'light' ? 'light' : 'dark';
    },
    apply: function (mode) {
      var r = this.resolved(mode);
      document.documentElement.setAttribute('data-theme', r);
      document.documentElement.setAttribute('data-theme-mode', mode || this.get());
      var meta = qs('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', r === 'light' ? '#f4f6fb' : '#070b18');
      qsa('[data-theme-toggle]').forEach(function (b) {
        b.setAttribute('aria-pressed', r === 'light' ? 'true' : 'false');
        var t = qs('[data-theme-label]', b);
        if (t) t.textContent = T(r === 'light' ? 'theme.light' : 'theme.dark');
        var use = qs('use', b);
        if (use) use.setAttribute('href', r === 'light' ? '#i-sun' : '#i-moon');
      });
    },
    set: function (mode) {
      try { localStorage.setItem(this.key, mode); } catch (e) { }
      this.apply(mode);
    },
    toggle: function () {
      this.set(this.resolved() === 'light' ? 'dark' : 'light');
    },
    init: function () {
      this.apply(this.get());
      var self = this;
      qsa('[data-theme-toggle]').forEach(function (b) {
        b.addEventListener('click', function () { self.toggle(); });
      });
      if (window.matchMedia) {
        window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', function () {
          if (self.get() === 'system') self.apply('system');
        });
      }
    }
  };

  /* ---------- Fancybox (yerel, gerektiğinde yüklenir) ---------- */
  var fancyPromise = null;
  function loadFancybox() {
    if (window.Fancybox) return Promise.resolve(true);
    if (fancyPromise) return fancyPromise;
    fancyPromise = new Promise(function (resolve) {
      var css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = 'vendor/fancybox/fancybox.css';
      document.head.appendChild(css);
      var code = window.PP_I18N ? window.PP_I18N.current() : 'en';
      var s1 = document.createElement('script');
      s1.src = 'vendor/fancybox/' + (code === 'tr' ? 'tr_TR' : code === 'ru' ? 'ru_RU' : 'en_EN') + '.umd.js';
      s1.onload = function () {
        var s2 = document.createElement('script');
        s2.src = 'vendor/fancybox/fancybox.umd.js';
        s2.onload = function () { resolve(true); };
        s2.onerror = function () { resolve(false); };
        document.head.appendChild(s2);
      };
      s1.onerror = function () { resolve(false); };
      document.head.appendChild(s1);
    });
    return fancyPromise;
  }

  function initFancybox(scope) {
    if (!window.Fancybox) {
      loadFancybox().then(function (ok) { if (ok) initFancybox(scope); });
      return;
    }
    var root = scope || document;
    if (!root.querySelectorAll('[data-fancybox]').length) return;
    try { window.Fancybox.bind('[data-fancybox]', {}); } catch (e) { }
  }

  /* ---------- Disqus (her yazı için ayrı konu) ---------- */
  var disqusState = { slug: '', loaded: false };
  var DISQUS_ERRORS = /(we were unable to load disqus|не удалось загрузить|disqus is not|not configured for this site)/i;

  function disqusConfig() {
    var d = CFG.disqus || {};
    return {
      shortname: String(d.shortname || '').trim().replace(/\.disqus\.com.*$/i, ''),
      mode: d.pageIdentifier === 'slug' ? 'slug' : 'url'
    };
  }

  /** Yazıya özgü konu kimliği: yazar, site adresi değişse de yorumlar yerinde kalır */
  function disqusId(post) {
    return 'preportal-article-' + post.slug;
  }

  function disqusThreadUrl(post) {
    return base() + 'post.html?slug=' + encodeURIComponent(post.slug);
  }

  /**
   * Disqus'u sayfaya bağlar.
   * opts: { theme, title, force }  — dil değişince aynı konu yeniden bağlanır.
   */
  function mountDisqus(post, hostEl, opts) {
    if (!hostEl) return;
    opts = opts || {};
    var cfg = disqusConfig();
    var token = String(post.slug) + '|' + (opts.theme || '') + '|' + cfg.shortname;

    if (hostEl.getAttribute('data-disqus-token') === token && disqusState.loaded && !opts.force) return;

    /* temizle */
    hostEl.innerHTML = '';
    hostEl.setAttribute('data-disqus-token', token);
    var old = qs('#disqus_thread_pp');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    try { delete window.DISQUS; delete window.disqus_config; } catch (e) { window.DISQUS = undefined; }
    disqusState.loaded = false;

    if (!cfg.shortname) {
      hostEl.innerHTML = '<div class="comments-empty">' +
        '<strong>' + esc(T('post.commentsNotConfigured')) + '</strong>' +
        '<p>' + esc(T('post.commentsNotConfiguredText')) + '</p></div>';
      return;
    }

    var identifier = cfg.mode === 'slug' ? disqusId(post) : disqusThreadUrl(post);

    var thread = document.createElement('div');
    thread.id = 'disqus_thread_pp';
    hostEl.appendChild(thread);

    /* Disqus yapılandırması: page nesnesi her zaman tanımlı olmalı */
    window.disqus_config = function () {
      var self = this;
      self.page = self.page || {};
      self.page.url = disqusThreadUrl(post);
      self.page.identifier = identifier;
      self.page.title = String(opts.title || post.title).slice(0, 190);
      self.language = (window.PP_I18N && window.PP_I18N.current()) || CFG.defaultLang;
    };

    var s = document.createElement('script');
    s.src = 'https://' + cfg.shortname + '.disqus.com/embed.js';
    s.setAttribute('data-timestamp', String(Date.now()));
    s.async = true;
    s.onload = function () { disqusState.loaded = true; };
    s.onerror = function () { showCommentsError(hostEl, post); };
    document.head.appendChild(s);

    /* yükleme kontrolü: iframe gelmezse/engellenirse bilgi kartı göster */
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      var box = qs('#disqus_thread_pp', hostEl);
      if (box) {
        var frame = box.querySelector('iframe');
        if (frame && (frame.offsetHeight > 20 || frame.clientHeight > 20)) { clearInterval(timer); disqusState.loaded = true; return; }
        if (DISQUS_ERRORS.test(box.textContent || '')) { clearInterval(timer); showCommentsError(hostEl, post); return; }
      }
      if (tries > 40) clearInterval(timer);
    }, 250);
  }

  function showCommentsError(hostEl, post) {
    hostEl.innerHTML = '<div class="comments-empty">' +
      '<strong>' + esc(T('post.commentsFailed')) + '</strong>' +
      '<p>' + esc(T('post.commentsFailedText')) + '</p>' +
      '<a class="btn btn--ghost btn--sm" href="' + esc(disqusThreadUrl(post)) + '#disqus_thread" target="_blank" rel="noopener">' +
      esc(T('post.commentsOpen')) + '</a></div>';
  }

  /* ---------- özel kaynaklar (reklam, custom css/js) ---------- */
  var INJECTED = { css: {}, js: {}, ad: {} };

  function injectStyle(id, css) {
    if (!css) return;
    var el = document.getElementById('pp-style-' + id);
    if (!el) {
      el = document.createElement('style');
      el.id = 'pp-style-' + id;
      document.head.appendChild(el);
    }
    el.textContent = css;
  }

  function injectScript(id, code) {
    if (!code) return;
    var old = document.getElementById('pp-script-' + id);
    if (old) old.parentNode.removeChild(old);
    var s = document.createElement('script');
    s.id = 'pp-script-' + id;
    /* try{} sarmalı yok: let/const/function tanımları global kalsın,
       hatalar tarayıcı konsoluna dosya/satır bilgisiyle düşsün */
    s.textContent = code;
    document.body.appendChild(s);
  }

  /**
   * HTML parçasını (script'ler dahil) hedefe ekler ve script'leri ÇALIŞTIRIR.
   * innerHTML ile eklenen <script> etiketleri tarayıcı tarafından asla
   * çalıştırılmaz — eski kodda reklamların görünmemesinin asıl nedeni buydu.
   * Script'ler sırayla yüklenir (ör. önce atOptions, sonra invoke.js).
   */
  function appendHtml(target, html) {
    var tpl = document.createElement('template');
    tpl.innerHTML = String(html || '');
    var nodes = Array.prototype.slice.call(tpl.content.childNodes);
    return nodes.reduce(function (chain, node) {
      return chain.then(function () {
        if (node.nodeName !== 'SCRIPT') {
          /* iç içe script'ler (ör. <div><script>) de çalışsın */
          var inner = node.querySelectorAll ? Array.prototype.slice.call(node.querySelectorAll('script')) : [];
          inner.forEach(function (s) { s.parentNode.removeChild(s); });
          target.appendChild(node);
          return inner.reduce(function (c, s) {
            return c.then(function () { return runScript(target, s); });
          }, Promise.resolve());
        }
        return runScript(target, node);
      });
    }, Promise.resolve());
  }

  function runScript(target, old) {
    return new Promise(function (resolve) {
      var s = document.createElement('script');
      Array.prototype.forEach.call(old.attributes, function (a) { s.setAttribute(a.name, a.value); });
      if (old.src) {
        /* sıra korunur; async olanlar beklenmez */
        var wait = !old.hasAttribute('async') && !old.hasAttribute('defer');
        if (!old.hasAttribute('async')) s.async = false;
        s.onload = s.onerror = function () { resolve(); };
        target.appendChild(s);
        if (!wait) resolve();
      } else {
        s.textContent = old.textContent;
        target.appendChild(s);
        resolve();
      }
    });
  }

  /** Kullanıcı <style>/<script> etiketiyle yapıştırdıysa etiketleri ayıklar */
  function unwrapTag(code, tag) {
    var str = String(code || '').trim();
    var re = new RegExp('^<' + tag + '\\b[^>]*>([\\s\\S]*?)<\\/' + tag + '>$', 'i');
    var m = str.match(re);
    return m ? m[1] : str;
  }

  /* Reklam slotları: data-ad="header|sidebar|inline|footer" → her eşleşen alana basılır */
  function adsConfig() {
    var rt = window.PREPORTAL_RUNTIME || CFG.runtime || {};
    return rt.ads || {};
  }

  /**
   * Her reklam kendi iframe'inde (srcdoc) çalışır:
   *  - document.write kullanan reklam kodları (atOptions/invoke.js) çalışır;
   *    sayfa yüklendikten sonra ana belgede document.write sayfayı silerdi.
   *  - Aynı kod birden çok slotta kullanılabilir: "container-<id>" gibi
   *    sabit kimlikler her iframe'de ayrı olduğundan çakışmaz.
   *  - Reklamın CSS/JS hatası sitenin kendisini bozamaz.
   * iframe aynı kökenlidir (sandbox yok); yüksekliği içeriğe göre ayarlanır.
   */
  function adFrame(a, key) {
    var frame = document.createElement('iframe');
    frame.className = 'ad-slot__frame';
    frame.setAttribute('title', T('ads.label'));
    frame.setAttribute('scrolling', 'no');
    frame.setAttribute('frameborder', '0');
    frame.setAttribute('data-ad-id', a.id || key);
    var scripts = (Array.isArray(a.scripts) ? a.scripts : []).map(function (src) {
      return '<script async src="' + esc(src) + '"><\/script>';
    }).join('');
    frame.srcdoc = '<!doctype html><html><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<base target="_blank">' +
      '<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}' +
      /* native banner'lar tam genişlik ister; sabit boyutlu banner'lar ortalanır */
      'body{text-align:center}body>*{margin-left:auto;margin-right:auto}</style>' +
      '</head><body>' + (a.code || '') + scripts + '</body></html>';

    function fit() {
      try {
        var doc = frame.contentDocument;
        if (!doc || !doc.body) return;
        var h = Math.max(doc.body.scrollHeight, doc.documentElement.scrollHeight);
        frame.style.height = h + 'px';
        var item = frame.parentNode;
        if (item) item.classList.toggle('is-empty', h < 2);
        updateSlotState(item && item.closest('.ad-slot'));
      } catch (e) { /* farklı kökene gittiyse son yükseklik kalır */ }
    }
    frame.addEventListener('load', function () {
      fit();
      try {
        var doc = frame.contentDocument;
        if ('ResizeObserver' in window) new ResizeObserver(fit).observe(doc.body);
        new MutationObserver(fit).observe(doc.body, { childList: true, subtree: true, attributes: true });
      } catch (e) { /* yoksay */ }
      /* geç yüklenen reklamlar için birkaç kontrol daha */
      [500, 1500, 4000].forEach(function (ms) { setTimeout(fit, ms); });
    });
    return frame;
  }

  /** Hiçbir reklam içerik üretmediyse "Advertisement" yazısı tek başına görünmez */
  function updateSlotState(slot) {
    if (!slot) return;
    var items = qsa('.ad-slot__item', slot);
    var filled = items.some(function (it) { return !it.classList.contains('is-empty'); });
    slot.classList.toggle('is-filled', filled);
  }

  function mountAdSlot(slot, ads) {
    var key = slot.getAttribute('data-ad');
    var list = Array.isArray(ads.slots)
      ? ads.slots.filter(function (a) {
          return a && a.enabled !== false && a.slot === key &&
            (String(a.code || '').trim() || (Array.isArray(a.scripts) && a.scripts.length));
        })
      : [];

    slot.setAttribute('data-ad-mounted', '1');
    if (!ads.enabled || !list.length) {
      slot.hidden = true;
      slot.innerHTML = '';
      return;
    }

    slot.hidden = false;
    slot.innerHTML = '<span class="ad-slot__label">' + esc(T('ads.label')) + '</span>';
    list.forEach(function (a) {
      var item = document.createElement('div');
      item.className = 'ad-slot__item is-empty';
      item.setAttribute('data-ad-id', a.id || key);
      slot.appendChild(item);
      item.appendChild(adFrame(a, key));
    });
  }

  function mountAds(scope, ads) {
    ads = ads || adsConfig();
    var root = scope || document;
    var slots = qsa('[data-ad]', root);
    if (root.nodeType === 1 && root.hasAttribute('data-ad')) slots.unshift(root);
    slots.forEach(function (slot) { mountAdSlot(slot, ads); });
  }

  /* Sonradan çizilen slotlar (ör. yazı sayfasındaki "inline", dil değişiminde
     yeniden çizilen içerik) otomatik doldurulur — eskiden yalnızca açılıştaki
     slotlar dolduruluyordu, yazı içi reklam hiç görünmüyordu. */
  var adObserver = null;
  function watchAdSlots() {
    if (adObserver || !('MutationObserver' in window)) return;
    adObserver = new MutationObserver(function (records) {
      records.forEach(function (r) {
        Array.prototype.forEach.call(r.addedNodes, function (n) {
          if (n.nodeType !== 1) return;
          var found = (n.matches && n.matches('[data-ad]') ? [n] : []).concat(qsa('[data-ad]', n));
          found.forEach(function (slot) {
            if (!slot.hasAttribute('data-ad-mounted')) mountAdSlot(slot, adsConfig());
          });
        });
      });
    });
    adObserver.observe(document.body, { childList: true, subtree: true });
  }

  /** config.runtime (data/runtime.js) → özel CSS, özel JS, head HTML, reklamlar */
  function mountRuntime() {
    var rt = window.PREPORTAL_RUNTIME || CFG.runtime || {};
    if (rt.customCss) injectStyle('custom', unwrapTag(rt.customCss, 'style'));

    /* head HTML: <meta>, <link>, <script> doğrudan <head>'e eklenir ve
       script'ler çalışır (eskiden gizli bir <div> içine innerHTML ile
       konuyordu: script'ler hiç çalışmıyordu). Bir kez eklenir. */
    if (rt.headHtml && !document.head.hasAttribute('data-pp-head-html')) {
      document.head.setAttribute('data-pp-head-html', '1');
      appendHtml(document.head, rt.headHtml);
    }

    mountAds(null, rt.ads);
    watchAdSlots();

    /* custom JS: düz JavaScript ya da <script> etiketli HTML olabilir */
    var js = String(rt.customJs || '').trim();
    if (js && !window.__ppCustomJsRan) {
      window.__ppCustomJsRan = true;
      if (/^<script\b[^>]*>[\s\S]*<\/script>$/i.test(js) && js.match(/<script\b/gi).length === 1 && !/<script\b[^>]*\bsrc=/i.test(js)) {
        injectScript('custom', unwrapTag(js, 'script'));
      } else if (/^</.test(js)) {
        appendHtml(document.body, js);
      } else {
        injectScript('custom', js);
      }
    }
  }

  function listenOnce(evt, fn) {
    if (document.readyState === 'complete' && evt === 'load') return fn();
    window.addEventListener(evt, fn, { once: true });
  }

  /* ---------- ikonlar ----------
   * Tek kaynak: assets/js/icons.js (adlar assets/icons/ klasöründen gelir).
   * Burada gömülü ikon listesi YOK — eski sürümdeki ICONS sözlüğü kaldırıldı,
   * çünkü kategori ikonu değiştiğinde çizim eski adla kalıyordu.
   */
  function icons() { return window.PrePortalIcons || null; }

  function icon(name, size) {
    var api = icons();
    if (api) return api.icon(name, size);
    /* icons.js yüklenmediyse sessiz boşluk yerine yalın daire */
    var s = Number(size) || 18;
    return '<svg class="icon" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>';
  }

  /** İkon adı gerçekten var mı? (kategori düzenlemede doğrulama) */
  function isKnownIcon(name) {
    var api = icons();
    return api ? api.isKnown(name) : !!name;
  }

  /** Adı çöz: { set, style, name, url } — önizleme için */
  function iconMeta(name) {
    var api = icons();
    return api ? api.iconMeta(name) : null;
  }

  /* ---------- dil seçici ---------- */
  function langOptions() {
    var avail = window.PP_I18N ? window.PP_I18N.available() : ['en'];
    var cur = window.PP_I18N ? window.PP_I18N.current() : 'en';
    return avail.map(function (code) {
      var label = { en: 'English', tr: 'Türkçe', ru: 'Русский' }[code] || code.toUpperCase();
      return '<button class="lang-menu__item' + (code === cur ? ' is-active' : '') + '" type="button" role="menuitemradio" aria-checked="' + (code === cur) + '" data-lang="' + esc(code) + '">' +
        '<span class="lang-menu__code">' + esc(code.toUpperCase()) + '</span>' +
        '<span class="lang-menu__name">' + esc(label) + '</span>' +
        (code === cur ? icon('check', 15) : '') +
        '</button>';
    }).join('');
  }

  function mountLang() {
    var btn = qs('[data-lang-toggle]');
    if (!btn) return;
    var wrap = btn.closest('.lang');
    var menu = qs('.lang-menu', wrap);
    if (!menu) return;

    function close() {
      wrap.classList.remove('is-open');
      btn.setAttribute('aria-expanded', 'false');
    }
    function render() {
      menu.innerHTML = '<div class="lang-menu__head">' + esc(T('actions.language')) + '</div>' + langOptions();
    }
    render();
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = !wrap.classList.contains('is-open');
      wrap.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) render();
    });
    menu.addEventListener('click', function (e) {
      var b = e.target.closest('[data-lang]');
      if (!b) return;
      var code = b.getAttribute('data-lang');
      close();
      if (!window.PP_I18N) return;
      /* iskelet, core'daki 'preportal:lang' dinleyicisiyle tazelenir */
      window.PP_I18N.setLang(code);
    });
    document.addEventListener('click', function (e) {
      if (!wrap.contains(e.target)) close();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') close();
    });
    document.addEventListener('preportal:lang', render);
  }

  /* ---------- iskelet (header/footer) ---------- */
  /* Sabit menü: yalnızca SİSTEM sayfaları.
     Kategoriler burada YOK — hepsi category/<slug>.js dosyalarından gelir
     ve menüye otomatik eklenir (catalog: {...} alanı olanlar ayrı sekme). */
  var NAV_ITEMS = [
    { href: 'index.html', key: 'nav.home', icon: 'home', menu: 'home' },
    /* "Kategoriler" sekmesi de tek katalog sayfasını kullanır (?cat=all) */
    { href: 'catalog.html?cat=all', key: 'nav.categories', icon: 'grid', menu: 'categories' },
    /* Blog ve Görsel artık üst çubukta sekme değil: kategorilerin açılır
       panellerinden ve mobil menüden erişilir (çubuk taşmasın). */
    { href: 'blog.html', key: 'nav.blog', icon: 'pen', menu: 'blog', drawerOnly: true },
    { href: 'upload.html', key: 'nav.media', icon: 'upload', menu: 'media', drawerOnly: true }
  ];

  /** Kategori dosyalarından gelen katalog sekmeleri (apps, games, …)
   *  Adlar getCategory() ile çözülür: dil değişince sekmeler de çevrilir. */
  function catalogNavItems() {
    return Object.keys(Store.categories).map(function (k) {
      return Store.categories[k] ? getCategory(k) : null;
    })
      .filter(function (c) { return !!c; })
      .sort(function (a, b) { return (a.order || 0) - (b.order || 0) || String(a.slug).localeCompare(String(b.slug)); })
      .map(function (c) {
        return {
          href: catPath(c.slug),
          key: '',
          label: c.name,
          icon: c.icon || DEFAULT_ICON,
          menu: 'catalog',
          slug: c.slug
        };
      });
  }

  /** Menüde gösterilecek tam liste (sabit sayfalar + kategori sekmeleri) */
  function navItems() {
    var out = NAV_ITEMS.filter(function (it) { return !it.drawerOnly; });
    var cats = catalogNavItems();
    if (!cats.length) return out;
    /* kategori sekmeleri "Kategoriler" ile "Blog" arasına girer */
    var at = out.findIndex(function (it) { return it.menu === 'blog'; });
    if (at === -1) at = out.length;
    return out.slice(0, at).concat(cats, out.slice(at));
  }

  /** Kategori menüsü: üst kategoriler + alt kategorileri */
  function navCategoryMenuHTML() {
    return categoryTree().map(function (c) {
      var kids = c.children || [];
      return '<div class="nav-cat">' +
        '<a class="nav-cat__title" href="' + catPath(c.slug) + '">' +
        icon(c.icon, 15) + '<span>' + esc(c.name) + '</span>' +
        '<small>' + num(c.total) + '</small></a>' +
        (kids.length ? '<div class="nav-cat__kids">' + kids.map(function (k) {
          return '<a href="' + catPath(k.slug) + '">' +
            '<span>' + esc(k.name) + '</span><small>' + num(k.count) + '</small></a>';
        }).join('') + '</div>' : '') +
        '</div>';
    }).join('');
  }

  /** Bir kategorinin alt ağacındaki kategoriler (kendisi hariç) */
  function navSubCategories(slug) {
    var set = descendantSlugs(slug).filter(function (s) { return s !== slug; });
    return categoriesWithCount().filter(function (c) { return set.indexOf(c.slug) !== -1; });
  }

  function navCatItems(list) {
    return list.map(function (c) {
      return {
        href: catPath(c.slug),
        label: c.name,
        /* etiket metni: alt menüde "Ad + sayı" bitişik görünmesin */
        text: c.name + (c.count != null ? ' (' + c.count + ')' : ''),
        icon: c.icon,
        count: c.count
      };
    });
  }

  function navMenuLink(item) {
    /* etiket: "Uygulamalar (0)" — ad ile sayı bitişik yazılmaz */
    var label = item.label || '';
    var count = (item.count == null) ? '' : ' <small class="nav-count">' + num(item.count) + '</small>';
    return '<a href="' + esc(item.href) + '">' +
      (item.icon ? icon(item.icon, 16) : '') +
      '<span>' + esc(label) + '</span>' + count +
      '</a>';
  }

  function navMenuGroupHTML(group) {
    var inner = '';
    if (group.title) inner += '<div class="nav-menu__head">' + esc(group.title) + '</div>';
    if (group.tree) inner += navCategoryMenuHTML();
    else inner += '<div class="nav-list">' + (group.items || []).map(navMenuLink).join('') + '</div>';
    return inner ? '<div class="nav-menu__group">' + inner + '</div>' : '';
  }

  function navMenuHTML(groups) {
    return groups.map(navMenuGroupHTML).join('');
  }

  /**
   * Üst menüdeki her öğenin açılır paneli.
   * Kategoriler ağaç olarak, diğerleri ilgili sayfa/kategori bağlantılarıyla listelenir.
   */
  function navMenuGroups(kind) {
    var all = categoriesWithCount();
    var top = all.filter(function (c) { return !c.parent || !Store.categories[c.parent]; });
    /* güvenlik: panel HER ZAMAN en az bir satır içerir (boş panel açılmaz) */
    var groups = navMenuGroupsRaw(kind, all, top);
    if (groups && groups.length) return groups;
    return [{ items: [{ href: 'index.html', label: T('nav.home'), icon: 'home' }] }];
  }

  function navMenuGroupsRaw(kind, all, top) {

    if (kind === 'categories') {
      return [
        {
          items: [{ href: 'catalog.html?cat=all', label: T('nav.categories'), icon: 'grid' }]
        },
        { tree: true }
      ];
    }

    /* kategori sekmesi (category/<slug>.js → catalog: {...}):
       kendi alt kategorileri + "tümü" bağlantısı; hepsi tek sayfada */
    if (kind === 'catalog' || kind.indexOf('catalog:') === 0) {
      var slug = kind.indexOf('catalog:') === 0 ? kind.slice(8) : '';
      var subs2 = slug ? navSubCategories(slug) : [];
      /* çevrilmiş kayıt: panel başlığı da dil değişiminde güncellenir */
      var cat = slug && Store.categories[slug] ? getCategory(slug) : null;
      /* panelin İLK satırı: bu bölümün kendi sayfası */
      var head = [{
        href: cat ? catPath(cat.slug) : 'catalog.html?cat=all',
        label: cat ? cat.name : T('nav.categories'),
        icon: cat ? cat.icon : DEFAULT_ICON
      }];
      /* alt kategoriler varsa listelenir; yoksa diğer kategoriler kısayol olur */
      var rest = subs2.length ? navCatItems(subs2) : navCatItems(top.filter(function (c) { return c.slug !== slug; }));
      return [
        { items: head },
        { title: subs2.length ? T('categories.subcategories') : T('nav.categories'), items: rest }
      ];
    }

    if (kind === 'blog') {
      return [
        { title: T('home.categoriesTitle'), items: navCatItems(top.slice(0, 6)) },
        {
          items: [
            { href: 'blog.html', label: T('footer.allPosts'), icon: 'pen' },
            { href: 'category.html', label: T('nav.categories'), icon: 'grid' }
          ]
        }
      ];
    }

    if (kind === 'media') {
      return [{
        items: [
          { href: 'upload.html', label: T('media.title'), icon: 'upload' },
          { href: 'create.html', label: T('studio.title'), icon: 'pen' },
          { href: 'edit.html', label: T('studio.modeEdit'), icon: 'save' },
          { href: 'admin.html', label: T('footer.admin'), icon: 'grid' }
        ]
      }];
    }

    /* ana sayfa: ilk satır o bölümün kendi sayfasıdır */
    return [{
      items: [
        { href: 'index.html', label: T('nav.home'), icon: 'home' },
        { href: 'blog.html', label: T('footer.allPosts'), icon: 'book' },
        { href: 'catalog.html?cat=all', label: T('nav.categories'), icon: 'grid' }
      ]
    }, {
      title: T('footer.editor'),
      items: [
        { href: 'create.html', label: T('footer.newPost'), icon: 'pencil' },
        { href: 'about.html', label: T('footer.about'), icon: 'globe' },
        { href: 'privacy.html', label: T('footer.privacy'), icon: 'shield' }
      ]
    }];
  }

  /** Menü etiketi: sabit sayfalar i18n anahtarından, kategoriler dosyadan */
  function navLabel(it) {
    if (it.key === 'nav.home') {
      /* çubukta tek kelime: Rusça "Главная", Türkçe "Ana Sayfa" yerine "Anasayfa"
         gibi uzun biçimler taşma yapıyordu */
      return T('nav.home');
    }
    return it.key ? T(it.key) : (it.label || '');
  }

  /** Menü bağlantısı: kategori sekmeleri HER ZAMAN catalog.html?cat=<slug> */
  function navHref(it) {
    if (it.menu === 'catalog' && it.slug) return catPath(it.slug);
    return it.href;
  }

  /**
   * Üst menüde tek öğe.
   * Açılır paneli olan öğe TEK bir düğmedir: tıklayınca panel açılır, panelin
   * ilk bağlantısı o bölümün ana sayfasıdır. Böylece ok ile bağlantının
   * yan yana durmasından doğan yanlış tıklama ve taşma sorunu kalmaz.
   */
  function navItemHTML(it, active) {
    var label = navLabel(it);
    var menuKind = it.menu === 'catalog' ? 'catalog:' + (it.slug || '') : it.menu;
    var groups = navMenuGroups(menuKind);
    if (!groups.length) {
      return '<a class="nav-link' + (active ? ' is-active' : '') + '" href="' + esc(navHref(it)) + '">' +
        icon(it.icon, 17) + '<span>' + esc(label) + '</span></a>';
    }
    /* İKİ AYRI HEDEF: bağlantı kendi sayfasını açar, üçgen yalnızca paneli açar.
       Panel HTML'i BURADA, iskeletle birlikte yazılır: JavaScript'e bağlı kalmaz. */
    var openLabel = label + ' · ' + T('actions.menu');
    return '<div class="nav-item nav-item--menu' + (active ? ' is-active' : '') + '" data-nav-menu' +
      ' data-nav-kind="' + esc(menuKind) + '">' +
      '<a class="nav-link nav-link--link" href="' + esc(navHref(it)) + '">' +
      icon(it.icon, 17) + '<span>' + esc(label) + '</span></a>' +
      '<span class="nav-sep" aria-hidden="true"></span>' +
      '<button class="nav-caret" type="button" data-nav-caret aria-expanded="false" aria-haspopup="true" ' +
      'aria-label="' + esc(openLabel) + '" title="' + esc(openLabel) + '">' + icon('chevron-down', 14) + '</button>' +
      '<div class="nav-menu">' + navMenuHTML(groups) + '</div></div>';
  }

  /**
   * Mobil menü (üç çizgi): üst çubukta görünmeyen bölümler burada listelenir.
   * Açılır panelli öğeler <details> olarak açılır; alt sayfalar içine girer.
   */
  function drawerHTML() {
    var bodyPage = document.body.getAttribute('data-page') || '';
    var currentCat = param('cat') || '';
    var out = [];
    NAV_ITEMS.forEach(function (it) {
      var label = navLabel(it);
      var href = navHref(it);
      var active = it.menu === 'catalog'
        ? (bodyPage === 'catalog' && currentCat === it.slug)
        : bodyPage === href.replace('.html', '').split('?')[0];
      var groups = navMenuGroups(it.menu);
      if (!groups.length) {
        out.push('<a class="drawer-link' + (active ? ' is-active' : '') + '" href="' + esc(href) + '">' +
          icon(it.icon, 17) + '<span>' + esc(label) + '</span></a>');
        return;
      }
      /* satır = kendi sayfasına giden bağlantı; ayrı üçgen = alt listeyi açar */
      out.push('<div class="drawer-group' + (active ? ' is-active' : '') + '">' +
        '<div class="drawer-row">' +
        '<a class="drawer-link" href="' + esc(href) + '">' + icon(it.icon, 17) +
        '<span>' + esc(label) + '</span></a>' +
        '<button class="drawer-toggle" type="button" data-drawer-toggle aria-expanded="false" ' +
        'aria-label="' + esc(label + ' · ' + T('actions.menu')) + '">' + icon('chevron-down', 16) + '</button>' +
        '</div>' +
        '<div class="drawer-sub" hidden>' + navMenuHTML(groups) + '</div></div>');
    });
    return '<div class="drawer-body">' + out.join('') + '</div>';
  }

  /**
   * Menü şeridi: sığmayan sekmeler şeridin içinde kayar.
   * Uçlardaki < ve > düğmeleri yalnızca kaydırılacak yer varsa görünür.
   */
  function mountNavScroller(header) {
    var nav = qs('.nav', header);
    var box = qs('[data-nav-scroller]', header);
    if (!nav || !box) return;

    /* Şerit artık overflow:visible (panel kırpılmasın diye) → kendi başına
       kaydırılamaz. Yatay kaydırmayı burada, sekme şeridinin üstünde
       transform ile yapıyoruz; oklar sadece taşma varsa görünür. */
    var offset = 0;

    var viewport = qs('.nav-viewport', header) || box.parentNode;

    function overflowBy() {
      /* içerik genişliği scroller'ın kendi ölçüsü, görünür genişlik viewport'ın */
      var inner = box.scrollWidth || 0;
      var vis = (viewport && viewport.clientWidth) || box.clientWidth || 0;
      return Math.max(0, inner - vis);
    }
    function applyOffset() {
      var max = overflowBy();
      if (offset > max) offset = max;
      if (offset < 0) offset = 0;
      box.style.transform = offset ? 'translateX(' + (-offset) + 'px)' : '';
      nav.classList.toggle('can-left', offset > 2);
      nav.classList.toggle('can-right', max - offset > 2);
    }
    function sync() { applyOffset(); }
    function step(dir) {
      /* görünür genişliğin ~%70'i kadar kaydır */
      /* bir sekme genişliği kadar kaydır: sekmeler yarım kesilmesin */
      var by = Math.max(140, Math.round(((viewport && viewport.clientWidth) || 400) * 0.8));
      offset += dir * by;
      applyOffset();
    }

    nav.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-nav-scroll]');
      if (btn) {
        e.preventDefault();
        closeNavMenus();
        step(Number(btn.getAttribute('data-nav-scroll')) || 1);
      }
    });
    /* ilk ölçüm: flex düzeni oturana kadar birkaç kez dene */
    [0, 60, 250, 800].forEach(function (ms) { setTimeout(applyOffset, ms); });
    window.addEventListener('resize', function () { offset = 0; applyOffset(); });
    /* yatay tekerlek / shift+tekerlek ile de kaydırılabilsin */
    box.addEventListener('wheel', function (e) {
      if (overflowBy() <= 2) return;
      if (Math.abs(e.deltaX) < Math.abs(e.deltaY) && !e.shiftKey) return;
      e.preventDefault();
      closeNavMenus();
      offset += (e.deltaX || e.deltaY);
      applyOffset();
    }, { passive: false });

    applyOffset();
    /* sekmeler sonradan da eklenebilir (kategoriler async geliyor) */
    if (window.ResizeObserver) new ResizeObserver(sync).observe(box);
    setTimeout(sync, 300);
  }

  /**
   * Mobil menü: satıra basınca o bölümün sayfası açılır, üçgene basınca
   * yalnızca alt liste açılır. İkisi birbirine karışmaz.
   */
  function mountDrawer(header) {
    var nav = qs('#primaryNav', header);
    if (!nav) return;
    nav.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-drawer-toggle]');
      if (!btn) return;
      e.preventDefault();
      var group = btn.closest('.drawer-group');
      var sub = qs('.drawer-sub', group);
      var open = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      group.classList.toggle('is-open', open);
      if (sub) sub.hidden = !open;
    });
  }

  function navHTML() {
    var bodyPage = document.body.getAttribute('data-page') || '';
    var currentCat = param('cat') || '';
    return navItems().map(function (it) {
      var key = it.href.replace('.html', '').split('?')[0];
      var active;
      if (it.menu === 'catalog') {
        active = (bodyPage === 'catalog' && currentCat === it.slug) || bodyPage === it.slug;
      } else {
        active = bodyPage === key || (key === 'blog' && bodyPage === 'category');
      }
      return navItemHTML(it, active);
    }).join('');
  }

  /* Açılır kategori menüsü: masaüstünde hover, dokunmatikte üçgene tıklama */
  var navMenusBound = false;
  function syncNavMenuState() {
    var nav = qs('.nav');
    if (!nav) return;
    var open = !!qs('[data-nav-menu].is-open') || !!nav.querySelector('[data-nav-menu]:hover');
    nav.classList.toggle('menu-open', open);
  }
  function closeNavMenus(except) {
    qsa('[data-nav-menu]').forEach(function (item) {
      if (item === except) return;
      item.classList.remove('is-open');
      var b = qs('[data-nav-caret]', item);
      if (b) b.setAttribute('aria-expanded', 'false');
    });
    syncNavMenuState();
  }

  /**
   * Açılır panelin konumu: sekmenin hemen altında; şeridin görünür alanı
   * dışına taşacaksa sağa/sola hizalanır. Panel DOM'da sekmenin içindedir,
   * bu yüzden .nav-viewport'un yatay kırpmasına takılmaması gerekir.
   */
  function placeNavPanel(item) {
    var menu = qs('.nav-menu', item);
    if (!menu) return;
    /* Konum CSS'te (sekmenin altında). Yalnızca görünür şeridin dışına
       taşarsa sağa/sola hizala. .nav-viewport yatayda kırptığı için panel
       pencerenin değil, ŞERİDİN sınırları içinde kalmalı. */
    menu.style.left = '';
    menu.style.right = '';
    menu.style.top = '';
    var r = item.getBoundingClientRect ? item.getBoundingClientRect() : null;
    if (!r) return;
    var vp = item.closest ? item.closest('.nav-viewport') : null;
    var bounds = vp ? vp.getBoundingClientRect() : null;
    var vw = window.innerWidth || 1280;
    var min = bounds ? bounds.left : 0;
    var max = bounds ? bounds.right : vw;
    var w = menu.offsetWidth || 300;

    if (r.left + w > max) {
      /* Sağ kenara sığmıyor: panelin sağ kenarını ŞERİDİN sağ kenarına
         hizala. Sekme şeritten taşmışsa (r.right > max) paneli ayrıca
         içeri çekmek gerekir; pozitif right değeri paneli sola kaydırır. */
      var shift = Math.max(0, Math.round(r.right - max));
      menu.style.left = 'auto';
      menu.style.right = shift + 'px';
      if (r.right - shift - w < min) {
        /* panel şeritten genişse görünür alanın soluna sabitle */
        menu.style.left = Math.round(min - r.left) + 'px';
        menu.style.right = 'auto';
      }
    } else if (r.left < min) {
      /* sekme soldan taşmışsa paneli görünür alanın içine çek */
      menu.style.left = Math.round(min - r.left) + 'px';
      menu.style.right = 'auto';
    }
  }

  /** Panel içeriğini (yeniden) üret: her açılışta taze içerik */
  function fillNavPanel(item) {
    var menu = qs('.nav-menu', item);
    if (!menu) return 0;
    var kind = item.getAttribute('data-nav-kind') || '';
    var groups = navMenuGroups(kind);
    menu.innerHTML = groups.length ? navMenuHTML(groups) : '';
    return menu.innerHTML.length;
  }
  /**
   * Üçgen düğmesi: paneli açar/kapatır.
   * Dinleyici BELGE düzeyinde (yakalama) durur: menü şeridi yeniden çizilse
   * ya da düğüm yer değiştirse de tıklama kaybolmaz. Panel her açılışta
   * yeniden doldurulur (kategoriler asenkron geldiği için bayat içerik kalmasın).
   */
  function toggleNavPanel(btn) {
    var item = btn.closest('[data-nav-menu]');
    if (!item) return;
    var open = !item.classList.contains('is-open');
    closeNavMenus(item);
    if (open) {
      var len = fillNavPanel(item);
      /* kategoriler henüz yüklenmediyse kısa bir süre sonra tekrar dene */
      if (!len) setTimeout(function () {
        if (item.classList.contains('is-open')) fillNavPanel(item);
      }, 400);
    }
    item.classList.toggle('is-open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    syncNavMenuState();
    if (open) placeNavPanel(item);
  }

  function bindNavMenus(header) {
    if (navMenusBound) return;
    navMenusBound = true;
    /* yakalama aşamasında: başka bir dinleyici stopPropagation yapsa bile çalışır */
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || typeof t.closest !== 'function') t = (t && t.parentElement) || null;
      var btn = t && t.closest ? t.closest('[data-nav-caret]') : null;
      if (btn) {
        e.preventDefault();
        e.stopPropagation();
        toggleNavPanel(btn);
        return;
      }
      /* panel içine tıklama: açık kalsın; panel dışı: kapat */
      if (!t || !t.closest || !t.closest('[data-nav-menu]')) closeNavMenus();
    }, true);
    /* Fareyle üzerine gelince CSS paneli açar; konumu burada hizala.
       Panel .nav-viewport içinde olduğu için şeridin dışına taşmamalı. */
    document.addEventListener('pointerover', function (e) {
      var t = e.target;
      if (!t || typeof t.closest !== 'function') return;
      var item = t.closest('[data-nav-menu]');
      if (!item) return;
      if (e.relatedTarget && item.contains(e.relatedTarget)) return;
      var menu = qs('.nav-menu', item);
      if (!menu) return;
      var nav = item.closest('.nav');
      if (nav) nav.classList.add('menu-open');
      if (!menu.firstElementChild) fillNavPanel(item);
      placeNavPanel(item);
    });
    /* Hover paneli kapanınca kenar solmalarını geri getir. */
    document.addEventListener('pointerout', function (e) {
      var t = e.target;
      if (!t || typeof t.closest !== 'function') return;
      var item = t.closest('[data-nav-menu]');
      if (!item) return;
      if (e.relatedTarget && item.contains(e.relatedTarget)) return;
      setTimeout(syncNavMenuState, 0);
    });
    window.addEventListener('resize', function () {
      qsa('[data-nav-menu].is-open').forEach(placeNavPanel);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeNavMenus();
    });
  }

  function socialHTML() {
    var soc = CFG.social || {};
    var items = [
      { label: 'Telegram', url: soc.telegram, svg: '<path d="m21 4-2.6 15.2a1 1 0 0 1-1.6.6l-4.3-3.2-2 2.1a1 1 0 0 1-1.7-.6l-.6-3.7-3.6-1.2a1 1 0 0 1 0-1.9L20 3.4a.8.8 0 0 1 1 .6Z"/>' },
      { label: 'X', url: soc.x, svg: '<path d="M4 4l16 16M20 4 4 20"/>' },
      { label: 'GitHub', url: soc.github, svg: '<path d="M9 19c-4 1.5-4-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 4.5-1.4 4.5-4.8 0-1.1-.4-2-1-2.7.1-.3.4-1.3-.1-2.6 0 0-1-.3-3.4 1.4a10 10 0 0 0-5 0C6.8 4.3 5.8 4.6 5.8 4.6c-.5 1.3-.2 2.3-.1 2.6-.6.7-1 1.6-1 2.7 0 3.4 1.7 4.5 4.5 4.8-.5.5-.5 1-.5 1.8V20"/>' },
      { label: 'RSS', url: soc.rss, svg: '<path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1.6"/>' }
    ].filter(function (i) { return i.url; });
    if (!items.length) return '';
    return '<div class="footer-social">' + items.map(function (i) {
      return '<a href="' + esc(i.url) + '" target="_blank" rel="noopener" aria-label="' + esc(i.label) + '" title="' + esc(i.label) + '">' +
        '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + i.svg + '</svg></a>';
    }).join('') + '</div>';
  }

  function mountChrome() {
    /* iskelet her dil değişiminde yeniden çizilir; yazı tipi/ölçek aynı kalır */
    var header = qs('[data-header]');
    if (header) {
      var cur = window.PP_I18N ? window.PP_I18N.current().toUpperCase() : 'EN';
      header.innerHTML = [
        '<div class="header-inner">',
        '<a class="brand" href="index.html" aria-label="' + esc(CFG.siteName) + '">',
        '<span class="brand-mark"><img src="' + esc(CFG.logo || 'assets/img/logo.png') + '" alt="" width="34" height="34"></span>',
        '<span class="brand-text"><strong>' + esc(CFG.siteName) + '</strong><small data-i18n="brand.tagline"></small></span>',
        '</a>',
        '<nav class="nav" id="primaryNav" aria-label="' + esc(T('actions.menu')) + '">' +
        '<button class="nav-arrow nav-arrow--prev" type="button" data-nav-scroll="-1" aria-label="' + esc(T('actions.prev')) + '">' + icon('chevron-left', 16) + '</button>' +
        '<div class="nav-viewport"><div class="nav-scroller" data-nav-scroller>' + navHTML() + '</div></div>' +
        '<button class="nav-arrow nav-arrow--next" type="button" data-nav-scroll="1" aria-label="' + esc(T('actions.next')) + '">' + icon('chevron-right', 16) + '</button>' +
        drawerHTML() + '</nav>',
        '<div class="header-actions">',
        '<button class="icon-btn search-btn" type="button" data-open-search aria-label="' + esc(T('actions.search')) + '" title="' + esc(T('actions.search')) + '">' + icon('search', 19) + '</button>',
        '<div class="lang" data-lang-wrap>',
        '<button class="icon-btn lang-btn" type="button" data-lang-toggle aria-haspopup="true" aria-expanded="false" aria-label="' + esc(T('actions.language')) + '" title="' + esc(T('actions.language')) + '">',
        icon('globe', 19), '<span class="lang-btn__code">' + esc(cur) + '</span>',
        '</button>',
        '<div class="lang-menu" role="menu"></div>',
        '</div>',
        '<a class="btn btn--primary btn--sm header-write" href="create.html">' + icon('pen', 16) + '<span>' + esc(T('actions.write')) + '</span></a>',
        '<button class="icon-btn nav-toggle" type="button" data-nav-toggle aria-expanded="false" aria-controls="primaryNav" aria-label="' + esc(T('actions.menu')) + '">' + icon('menu', 20) + '</button>',
        '</div>',
        '</div>'
      ].join('');

      var toggle = qs('[data-nav-toggle]', header);
      if (toggle) toggle.addEventListener('click', function () {
        var open = header.classList.toggle('nav-open');
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        var nav = qs('#primaryNav', header);
        if (nav) nav.setAttribute('aria-hidden', open ? 'false' : 'true');
        document.body.classList.toggle('no-scroll', open);
      });
      mountNavScroller(header);
      mountDrawer(header);

      document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || !header.classList.contains('nav-open')) return;
        header.classList.remove('nav-open');
        if (toggle) toggle.setAttribute('aria-expanded', 'false');
        var nav = qs('#primaryNav', header);
        if (nav) nav.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('no-scroll');
      });
      bindNavMenus(header);
      /* iskelet çizildikten sonra panelleri bir kez tazele: kategoriler
         asenkron geldiği için ilk HTML boş olabilir */
      setTimeout(function () {
        qsa('[data-nav-menu]', header).forEach(fillNavPanel);
      }, 0);
    }

    var footer = qs('[data-footer]');
    if (footer) {
      var cats = categoryTree().slice(0, 6).map(function (c) {
        return '<li><a href="' + esc(catPath(c.slug)) + '">' + esc(c.name) + ' <span class="footer-count">' + num(c.total) + '</span></a></li>';
      }).join('');
      footer.innerHTML = [
        '<div class="footer-inner">',
        '<div class="footer-brand">',
        '<a class="brand" href="index.html"><span class="brand-mark"><img src="' + esc(CFG.logo || 'assets/img/logo.png') + '" alt="" width="30" height="30"></span><span class="brand-text"><strong>' + esc(CFG.siteName) + '</strong></span></a>',
        '<p>' + esc(CFG.description || '') + '</p>',
        '<p class="footer-note">' + icon('code', 15) + ' <span data-i18n="footer.note"></span></p>',
        socialHTML(),
        '</div>',
        '<div class="footer-col"><h4 data-i18n="footer.explore"></h4><ul>',
        '<li><a href="index.html" data-i18n="nav.home"></a></li>',
        '<li><a href="category.html" data-i18n="nav.categories"></a></li>',
        '<li><a href="blog.html" data-i18n="footer.allPosts"></a></li>',
        /* katalog sekmeleri: kategori dosyalarından (sabit HTML yok) */
        catalogNavItems().map(function (c) {
          return '<li><a href="' + esc(catPath(c.slug)) + '">' + icon(c.icon, 14) + ' ' + esc(c.label) + '</a></li>';
        }).join(''),
        '</ul></div>',
        '<div class="footer-col"><h4 data-i18n="footer.categories"></h4><ul>' + (cats || '<li class="muted" data-i18n="footer.noCategories"></li>') + '</ul></div>',
        '<div class="footer-col"><h4 data-i18n="footer.editor"></h4><ul>',
        '<li><a href="create.html" data-i18n="footer.newPost"></a></li>',
        '<li><a href="edit.html" data-i18n="footer.editPost"></a></li>',
        '<li><a href="create.html?tab=publish" data-i18n="footer.publishTool"></a></li>',
        '<li><a href="upload.html" data-i18n="footer.mediaTool"></a></li>',
        '<li><a href="admin.html" data-i18n="footer.admin"></a></li>',
        '<li><a href="about.html" data-i18n="footer.about"></a></li>',
        '<li><a href="privacy.html" data-i18n="footer.privacy"></a></li>',
        (CFG.social && CFG.social.rss ? '<li><a href="' + esc(CFG.social.rss) + '" data-i18n="footer.rss"></a></li>' : ''),
        '</ul></div>',
        '</div>',
        '<div class="footer-bottom"><span data-i18n-tpl="footer.rights"></span>',
        '<span class="footer-badges"><span class="pill">HTML</span><span class="pill">CSS</span><span class="pill">JavaScript</span></span></div>'
      ].join('');
    }

    if (window.PP_I18N) window.PP_I18N.apply();
    Theme.apply(Theme.get());
    mountLang();
  }

  /* ---------- arama katmanı ---------- */
  function mountSearch(rebuild) {
    var modal = qs('#searchModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'searchModal';
      modal.className = 'search-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.innerHTML = [
        '<div class="search-panel">',
        '<div class="search-field">' + icon('search', 20),
        '<input type="search" id="searchInput" autocomplete="off">',
        '<button class="icon-btn" type="button" data-close-search aria-label="' + esc(T('actions.close')) + '">' + icon('close', 18) + '</button>',
        '</div>',
        '<div class="search-filters" id="searchFilters"></div>',
        '<div class="search-results" id="searchResults"></div>',
        '<div class="search-foot"><kbd>Esc</kbd> <span data-i18n="search.foot"></span></div>',
        '</div>'
      ].join('');
      document.body.appendChild(modal);

      var input = qs('#searchInput', modal);
      var results = qs('#searchResults', modal);
      var filters = qs('#searchFilters', modal);
      var activeCat = '';
      var lastResults = [];

      function renderFilters() {
        var cats = categoriesWithCount();
        filters.innerHTML = ['<button class="chip' + (activeCat === '' ? ' is-active' : '') + '" type="button" data-scat="">' + esc(T('search.all')) + '</button>']
          .concat(cats.map(function (c) {
            return '<button class="chip' + (activeCat === c.slug ? ' is-active' : '') + '" type="button" data-scat="' + esc(c.slug) + '">' + esc(c.name) + '</button>';
          })).join('');
      }

      function render(q) {
        if (!q) {
          lastResults = [];
          results.innerHTML = '<p class="search-hint">' + esc(T('search.hint')) + '</p>';
          return;
        }
        lastResults = searchPosts(q).filter(function (p) { return !activeCat || p.category === activeCat; }).slice(0, 8);
        if (!lastResults.length) {
          results.innerHTML = '<p class="search-hint">' + esc(T('search.noResults', { q: q })) + '</p>';
          return;
        }
        results.innerHTML = lastResults.map(function (p) {
          return '<a class="search-result" href="post.html?slug=' + encodeURIComponent(p.slug) + '">' +
            '<span class="search-result__title">' + esc(p.title) + '</span>' +
            '<span class="search-result__meta">' + esc(getCategory(p.category).name) + ' · ' + esc(formatDate(p.date)) + '</span>' +
            '</a>';
        }).join('');
      }

      filters.addEventListener('click', function (e) {
        var b = e.target.closest('[data-scat]');
        if (!b) return;
        activeCat = b.getAttribute('data-scat');
        renderFilters();
        render(input.value.trim());
      });
      input.addEventListener('input', function () { render(input.value.trim()); });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && lastResults.length) {
          location.href = 'post.html?slug=' + encodeURIComponent(lastResults[0].slug);
        }
      });
      modal._renderFilters = renderFilters;
      modal._render = render;
      modal._input = input;
      modal._filters = filters;
      modal._results = results;
    }

    if (rebuild) {
      var inp = modal._input;
      var fl = modal._filters;
      if (inp) inp.setAttribute('placeholder', T('search.placeholder'));
      if (fl && modal._renderFilters) modal._renderFilters();
      if (modal._results && inp) modal._render(inp.value.trim());
      if (window.PP_I18N) window.PP_I18N.apply(modal);
      return;
    }

    var input = modal._input;
    var filters = modal._filters;
    input.setAttribute('placeholder', T('search.placeholder'));
    input.setAttribute('aria-label', T('actions.search'));
    modal.setAttribute('aria-label', T('search.title'));

    function open() {
      if (!filters.childElementCount) modal._renderFilters();
      modal.classList.add('is-open');
      document.body.classList.add('no-scroll');
      setTimeout(function () { input.focus(); }, 30);
    }
    function close() {
      modal.classList.remove('is-open');
      document.body.classList.remove('no-scroll');
    }

    document.addEventListener('click', function (e) {
      if (e.target.closest('[data-open-search]')) { e.preventDefault(); open(); }
      if (e.target.closest('[data-close-search]') || e.target === modal) close();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && modal.classList.contains('is-open')) close();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open(); }
      if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName) && !modal.classList.contains('is-open')) {
        e.preventDefault(); open();
      }
    });
  }

  /* ---------- görünürlük animasyonları ---------- */
  function reveal() {
    var els = qsa('[data-reveal]:not(.is-revealed)');
    if (!els.length) return;
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      els.forEach(function (el) { el.classList.add('is-revealed'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add('is-revealed');
          io.unobserve(en.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
    els.forEach(function (el, i) {
      el.style.setProperty('--reveal-delay', (i % 6) * 55 + 'ms');
      io.observe(el);
    });
  }

  /* ---------- kart şablonları ---------- */
  function postCard(p, variant) {
    var cat = getCategory(p.category);
    var author = getUser(p.author);
    return [
      '<article class="card post-card ' + (variant || '') + '" data-reveal>',
      '<a class="card-media" href="post.html?slug=' + encodeURIComponent(p.slug) + '" aria-label="' + esc(p.title) + '">',
      p.cover ? '<img src="' + esc(p.cover) + '" alt="' + esc(p.title) + '" loading="lazy" decoding="async">' : '<span class="card-media__fallback">' + icon('sparkle', 26) + '</span>',
      '<span class="badge badge--cat">' + esc(cat.name) + '</span>',
      p.featured ? '<span class="badge badge--feat">' + icon('star', 12) + ' ' + esc(T('home.featuredBadge')) + '</span>' : '',
      '</a>',
      '<div class="card-body">',
      '<h3 class="card-title"><a href="post.html?slug=' + encodeURIComponent(p.slug) + '">' + esc(p.title) + '</a></h3>',
      '<p class="card-excerpt">' + esc(truncate(p.excerpt || stripTags(p.content), 120)) + '</p>',
      '<div class="card-meta">',
      '<span class="meta-item">' + icon('user', 14) + esc(author.name) + '</span>',
      '<span class="meta-item">' + icon('clock', 14) + esc(formatDate(p.date)) + '</span>',
      '<span class="meta-item">' + icon('eye', 14) + esc(T('post.readingTime', { n: readingTime(p.content) })) + '</span>',
      '</div>',
      '</div>',
      '</article>'
    ].join('');
  }

  function postRow(p) {
    var cat = getCategory(p.category);
    return [
      '<a class="row-card" href="post.html?slug=' + encodeURIComponent(p.slug) + '" data-reveal>',
      '<span class="row-card__thumb">',
      p.cover ? '<img src="' + esc(p.cover) + '" alt="" loading="lazy" decoding="async">' : '<span class="row-card__fallback">' + icon('sparkle', 20) + '</span>',
      '</span>',
      '<span class="row-card__body">',
      '<span class="row-card__title">' + esc(p.title) + '</span>',
      '<span class="row-card__excerpt">' + esc(truncate(p.excerpt || stripTags(p.content), 110)) + '</span>',
      '<span class="row-card__meta"><span class="badge badge--ghost">' + esc(cat.name) + '</span>' + esc(formatDate(p.date)) + ' · ' + esc(T('post.readingTime', { n: readingTime(p.content) })) + '</span>',
      '</span>',
      '</a>'
    ].join('');
  }

  function emptyState(title, text, action) {
    return '<div class="empty-state" data-reveal>' + icon('sparkle', 28) +
      '<h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' + (action || '') + '</div>';
  }

  /* ---------- içindekiler (TOC) ---------- */
  function buildTOC(container, target) {
    if (!container || !target) return;
    var heads = qsa('h2, h3', container);
    if (heads.length < 2) return;
    heads.forEach(function (h, i) {
      if (!h.id) h.id = slugify(h.textContent) || ('section-' + i);
    });
    target.innerHTML = heads.map(function (h) {
      return '<a href="#' + h.id + '" class="' + (h.tagName === 'H3' ? 'is-h3' : '') + '">' + esc(h.textContent) + '</a>';
    }).join('');
    var links = qsa('a', target);
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          links.forEach(function (l) { l.classList.toggle('is-active', l.getAttribute('href') === '#' + en.target.id); });
        });
      }, { rootMargin: '-20% 0px -70% 0px' });
      heads.forEach(function (h) { io.observe(h); });
    }
  }

  /* ---------- sayfa iskeleti ---------- */
  async function init() {
    Theme.init();
    if (window.PP_I18N) await window.PP_I18N.init();
    await loadAll();
    mountChrome();
    mountSearch();
    mountRuntime();
    /* her sayfada asıl adres; yazı sayfası kendi canonical'ını sonra yazar */
    setCanonical(defaultCanonical());

    /* Dil her değiştiğinde iskelet (menü, arama, altbilgi) anında yenilenir.
     * Sayfa içerikleri kendi 'preportal:lang' dinleyicileriyle çizilir. */
    if (window.PP_I18N && window.PP_I18N.onLangChange) {
      window.PP_I18N.onLangChange(function () {
        mountChrome();
        mountSearch(true);
        if (window.PP_I18N.apply) window.PP_I18N.apply(document);
      });
    }

    document.dispatchEvent(new CustomEvent('preportal:ready'));
    reveal();
  }

  window.PrePortal = {
    CFG: CFG,
    Store: Store,
    t: T,
    ready: init,
    init: init,
    allPosts: allPosts,
    publishedPosts: publishedPosts,
    postsByCategory: postsByCategory,
    postsByAuthor: postsByAuthor,
    categoriesWithCount: categoriesWithCount,
    childCategories: childCategories,
    descendantSlugs: descendantSlugs,
    categoryTree: categoryTree,
    postsInCategoryTree: postsInCategoryTree,
    allTags: allTags,
    getCategory: getCategory,
    getUser: getUser,
    searchPosts: searchPosts,
    searchManifest: searchManifest,
    searchIndexReset: searchIndexReset,
    fold: fold,
    prefixes: prefixes,
    postKeywords: postKeywords,
    applySeoKeywords: applySeoKeywords,
    setCanonical: setCanonical,
    setNoindex: setNoindex,
    injectSchema: injectSchema,
    ancestorsOf: ancestorsOf,
    mountRuntime: mountRuntime,
    mountAds: mountAds,
    injectStyle: injectStyle,
    injectScript: injectScript,
    engine: engine,
    manifestList: manifestList,
    disqusId: disqusId,
    disqusThreadUrl: disqusThreadUrl,
    relatedPosts: relatedPosts,
    adjacentPosts: adjacentPosts,
    postCard: postCard,
    postRow: postRow,
    emptyState: emptyState,
    esc: esc,
    stripTags: stripTags,
    truncate: truncate,
    slugify: slugify,
    formatDate: formatDate,
    formatTime: formatTime,
    formatDateTime: formatDateTime,
    relTime: relTime,
    readingTime: readingTime,
    num: num,
    param: param,
    qs: qs,
    qsa: qsa,
    download: download,
    copyText: copyText,
    toast: toast,
    icon: icon,
    isKnownIcon: isKnownIcon,
    iconMeta: iconMeta,
    catPath: catPath,
    iconURL: function (name) { return icons() ? icons().iconURL(name) : ''; },
    prefetchIcons: function (names) { if (icons() && icons().prefetch) icons().prefetch(names); },
    iconSets: function () { return icons() ? icons().iconSets() : {}; },
    iconsIn: function (set, style) { return icons() ? icons().iconsIn(set, style) : []; },
    iconNames: function () { return icons() ? icons().iconNames() : []; },
    iconGroups: function () { return icons() ? icons().iconGroups() : {}; },
    searchIcons: function (q, n) { return icons() ? icons().searchIcons(q, n) : []; },
    Theme: Theme,
    initFancybox: initFancybox,
    mountDisqus: mountDisqus,
    reveal: reveal,
    loadFancybox: loadFancybox,
    buildTOC: buildTOC,
    mountChrome: mountChrome,
    /* menü: kategori dosyalarından gelen sekmeler dahil */
    navItems: navItems,
    catalogNavItems: catalogNavItems,
    base: base
  };
})();
