/**
 * How PrePortal works
 * PrePortal · p/how-preportal-works.js
 * Updated for the 2026 release: data-driven categories, embedded icon catalog,
 * single catalog page. Written by the PrePortal publish tool.
 */
window.PREPORTAL_POST.register({
  slug: 'how-preportal-works',
  title: 'How PrePortal works: a static site that feels dynamic',
  excerpt: 'No server, no database, no build step — yet categories, icons and the admin panel are all generated from plain JavaScript files. A tour of how the 2026 release of PrePortal is put together.',
  category: 'news',
  author: 'preportal',
  date: '2026-01-12T10:00:00.000Z',
  updated: '2026-11-28T18:00:00.000Z',
  tags: ['preportal', 'github-pages', 'javascript', 'guide', 'architecture'],
  /* SEO: used for search and crawlers, never shown on the page */
  keywords: [
    'how does preportal work',
    'static blog no server',
    'github pages blog',
    'javascript static site',
    'serverless blog',
    'preportal architecture',
    'data-driven categories',
    'icon system svg'
  ],
  cover: '',
  featured: true,
  platform: 'Web',
  content: [
    '<p>PrePortal is a blog that runs without a server. There is no database, no CMS behind a login and no build pipeline: every page is plain HTML, CSS and JavaScript, published straight from a GitHub repository to GitHub Pages. What makes it feel like a modern application is a small content engine that runs in the visitor\'s browser and assembles each page from a handful of JavaScript files.</p>',
    '<p>This article walks through how the current release is put together — the file layout, the publishing flow, the data-driven category system, the icon engine and the admin panel — so that anyone extending the site knows where each piece lives.</p>',

    '<h2>One rule: content is data, not markup</h2>',
    '<p>Nothing in PrePortal is hand-written into HTML pages. A post, an author or a category is a small JavaScript file that calls a <code>register()</code> function. The pages load those files, build an index in memory and render everything from it. Adding content means adding a file — never editing a template.</p>',
    '<pre><code>window.PREPORTAL_POST.register({\n  slug: \'my-post\',\n  title: \'My post\',\n  category: \'guides\',\n  tags: [\'guide\'],\n  content: \'&lt;p&gt;Hello&lt;/p&gt;\'\n});</code></pre>',
    '<p>The same pattern applies to authors (<code>window.PREPORTAL_USER.register</code>) and categories (<code>window.PREPORTAL_CATEGORY.register</code>). Because the data is JavaScript rather than JSON, a file can be fetched from a static host without any cross-origin setup, and it can carry comments or small helpers if it ever needs to.</p>',

    '<h2>Folder layout</h2>',
    '<div class="table-wrap"><table><thead><tr><th>Path</th><th>What lives there</th></tr></thead><tbody>',
    '<tr><td><code>p/</code></td><td>Posts — one file per article, <code>p/&lt;slug&gt;.js</code></td></tr>',
    '<tr><td><code>users/</code></td><td>Author profiles — <code>users/&lt;user&gt;.js</code></td></tr>',
    '<tr><td><code>category/</code></td><td>Categories — <code>category/&lt;slug&gt;.js</code>, the single source of truth</td></tr>',
    '<tr><td><code>lang/</code></td><td>Language packs: <code>en.json</code>, <code>tr.json</code>, <code>ru.json</code></td></tr>',
    '<tr><td><code>data/</code></td><td>Site settings (<code>config.js</code>), panel overrides (<code>runtime.js</code>), optional search index</td></tr>',
    '<tr><td><code>assets/js/</code></td><td>The engine: <code>engine.js</code>, <code>core.js</code>, <code>icons.js</code>, page scripts, <code>publisher.js</code></td></tr>',
    '<tr><td><code>assets/icons/</code></td><td>3,197 SVG icons (Lucide + Tabler) and the generated <code>catalog.js</code></td></tr>',
    '<tr><td><code>tools/</code></td><td>Developer scripts, such as <code>build-icons.js</code></td></tr>',
    '</tbody></table></div>',
    '<p>There are no per-category HTML pages. <code>apps.html</code> and <code>games.html</code> — the last two leftovers of the old approach — were removed in this release: a category is a JavaScript file, and the page that shows it is shared.</p>',

    '<h2>Categories are data, and the menu follows</h2>',
    '<p>A category is a dozen lines. It carries a name, a description, an icon, an order and an optional <code>catalog</code> block:</p>',
    '<pre><code>window.PREPORTAL_CATEGORY.register({\n  slug: \'apps\',\n  name: \'Apps\',\n  description: \'APK, mobile and desktop app reviews.\',\n  icon: \'category\',\n  order: 10,\n  catalog: {\n    eyebrow: \'catalog.appsEyebrow\',\n    title: \'catalog.appsTitle\',\n    lead: \'catalog.appsLead\'\n  }\n});</code></pre>',
    '<ul>',
    '<li><strong><code>icon</code></strong> — the file name of an icon inside <code>assets/icons</code>, picked from the admin panel.</li>',
    '<li><strong><code>catalog</code></strong> — when present, the category also gets its own tab in the header and its own heading on the catalog page. Leave it out and the category stays in the archive and the filters only.</li>',
    '<li><strong><code>parent</code></strong> — set it to another slug to build sub-categories.</li>',
    '<li><strong><code>order</code></strong> — controls the position of the tab in the menu.</li>',
    '</ul>',
    '<p>The header navigation is generated from these files at load time, so the menu can never drift out of sync with the content. One shared page, <code>catalog.html?cat=&lt;slug&gt;</code>, renders any category: the heading, the intro text and the grid all come from the category file, and a single helper — <code>P.catPath(slug)</code> — is the only place in the codebase that builds a category URL.</p>',
    '<blockquote>Adding a category is one new file in <code>category/</code>. No HTML, no menu edit, no page to copy.</blockquote>',

    '<h2>The icon engine</h2>',
    '<p>Every icon on the site comes from real SVG files, not from a hardcoded list inside the code. The icon layer knows about three sets: Lucide (outline), Tabler outline and Tabler filled — 3,197 files in total, plus tags for search.</p>',
    '<p>Loading thousands of icons individually would be slow, so <code>tools/build-icons.js</code> scans the folders and writes <code>assets/icons/catalog.js</code>: the list of names, the search tags, the editor groups, and — for the icons the interface actually uses — the SVG geometry itself. Run it after adding icons:</p>',
    '<pre><code>node tools/build-icons.js          # regenerate the catalog\nnode tools/build-icons.js --check  # verify it is up to date</code></pre>',
    '<p>Because the used icons arrive embedded in that single file, the browser draws them without a single extra request; anything else is fetched once and cached. The <code>--check</code> flag is there for CI and for peace of mind: it fails if the catalog is stale.</p>',
    '<p>Icons are always drawn with <code>currentColor</code>, so they inherit the theme, the light/dark switch and the accent colour without any per-icon CSS.</p>',

    '<h2>The admin panel</h2>',
    '<p><code>admin.html</code> is a full content manager that needs no backend. It reads the same files the site reads, lets you edit a post, an author or a category in a form, and then <em>downloads</em> the generated JavaScript file. Consistency checks warn before you publish — an unknown icon name, a duplicate slug, a category that would become its own parent.</p>',
    '<ul>',
    '<li><strong>Posts</strong> — edit, duplicate, re-categorise, set cover, version, download links.</li>',
    '<li><strong>Categories</strong> — name and description in every language, parent, order, and an icon picker with search, set filter and tag groups. The picker shows the icon exactly as the site will draw it.</li>',
    '<li><strong>Authors</strong> — profile, avatar, role and links.</li>',
    '<li><strong>Overview</strong> — which content source was used, how many posts were found, and a re-scan button.</li>',
    '</ul>',

    '<h2>How the browser finds the content</h2>',
    '<p>The engine never relies on a single source. It tries them in order and falls back gracefully:</p>',
    '<ol>',
    '<li>The GitHub Tree API for the repository named in <code>data/config.js</code> — public, no token needed.</li>',
    '<li>A cached list in <code>localStorage</code>, valid for 24 hours, so repeat visits are instant and offline.</li>',
    '<li>The static fallback lists such as <code>p/index.js</code>.</li>',
    '<li>Finally, probing the slugs that appear in links on the page.</li>',
    '</ol>',
    '<p>That is why the site keeps working when GitHub\'s API rate-limits a visitor, and why local development needs nothing more than a static file server with directory listing enabled.</p>',

    '<h2>Publishing a post</h2>',
    '<ol>',
    '<li>Write the article in the publishing studio (<code>create.html</code>), which ships CKEditor 5 locally — no CDN.</li>',
    '<li>Open the publish tab and download the generated <code>p/&lt;slug&gt;.js</code>.</li>',
    '<li>Drop the file into the repository. The post index updates itself; there is nothing else to edit.</li>',
    '<li>Commit and push. GitHub Pages serves the new article within seconds.</li>',
    '</ol>',
    '<p>Images can be prepared in the browser too: <code>upload.html</code> converts and compresses them to WebP before they are committed, so the repository stays small.</p>',

    '<h2>Three languages, switched instantly</h2>',
    '<p>No interface text is hardcoded. Every label lives in a JSON language pack under <code>lang/</code>, and the globe button in the header switches between English, Turkish and Russian. The choice is stored in the browser and applied to the current page without a reload — menu, footer, search, cards, the article itself and the admin panel all repaint in the same moment.</p>',
    '<p>Dates and numbers follow the selected language, and Fancybox, the lightbox used for images, is translated as well.</p>',

    '<h2>Comments that survive a move</h2>',
    '<p>Each article has its own Disqus thread, identified by the post slug rather than the URL. If the site ever changes address, the discussion stays attached to the article. If Disqus is blocked or fails to load, the page shows a short notice and a link to open the comments in a new tab — the article itself is never affected.</p>',

    '<h2>What changed in this release</h2>',
    '<ul>',
    '<li>Categories moved completely into <code>category/&lt;slug&gt;.js</code>; the last per-category HTML pages were deleted.</li>',
    '<li>The header menu and the catalog page are now generated from category data.</li>',
    '<li>A new icon engine reads the real SVG folders, with an admin icon picker that previews the actual file.</li>',
    '<li>The icon catalog is generated by a script, versioned by content hash and checked with <code>--check</code>.</li>',
    '<li>Icons used by the interface are embedded, so pages open without a burst of icon requests.</li>',
    '<li>The admin panel gained consistency warnings for icons, slugs and category parents.</li>',
    '</ul>',
    '<p>The result is a site that is still nothing but static files — but the files describe the content, and the browser does the rest.</p>'
  ].join('')
});
