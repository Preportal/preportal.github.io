#!/usr/bin/env node
/**
 * PrePortal — tools/build-index.js
 *
 * Kategori dizinini üretir: data/categories.js
 * Tek kaynak `category/*.js` dosyalarıdır; bu betik onları tarar ve slug
 * listesini yazar. İçerik motoru (engine.js) klasörü listeleyemediği
 * durumda bu listeyi yedek olarak kullanır — bu yüzden yeni kategori
 * ekledikten sonra bu betiği çalıştırmak gerekir.
 *
 *   node tools/build-index.js           # data/categories.js'i yeniden üret
 *   node tools/build-index.js --check   # güncel mi? (değilse çıkış kodu 1)
 *
 * Not: Klasör listeleme açık olsa bile (GitHub ağacı / yerel sunucu) bu
 * liste her zaman güncel tutulmalıdır; aksi hâlde yeni kategori
 * keşfedilemeyen ortamlarda menüde görünmez.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CAT_DIR = path.join(ROOT, 'category');
const OUT = path.join(ROOT, 'data', 'categories.js');

/** category/*.js dosyalarının slug'ları (alfabetik, sıralı) */
function slugs() {
  let files = [];
  try {
    files = fs.readdirSync(CAT_DIR);
  } catch (e) {
    return [];
  }
  const out = [];
  for (const file of files) {
    if (!file.endsWith('.js') || file === 'index.js') continue;
    const text = fs.readFileSync(path.join(CAT_DIR, file), 'utf8');
    const m = /slug\s*:\s*['"]([^'"]+)['"]/.exec(text);
    if (m) out.push(m[1]);
  }
  return out.sort();
}

function render(list) {
  return [
    '/**',
    ' * PrePortal — kategori dizini',
    ' * PrePortal · otomatik üretildi — ELLE DÜZENLEMEYİN',
    ' * Yeniden üretmek için: node tools/build-index.js',
    ' * ' + list.length + ' kategori (category/*.js dosyalarından üretilir)',
    ' */',
    'window.PREPORTAL_CATEGORIES = [',
    list.map((s) => '  ' + JSON.stringify(s)).join(',\n'),
    '];',
    ''
  ].join('\n');
}

function main() {
  const list = slugs();
  const text = render(list);
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';

  if (process.argv.includes('--check')) {
    if (current !== text) {
      console.error('✖ data/categories.js güncel değil — "node tools/build-index.js" çalıştırın.');
      process.exit(1);
    }
    console.log('✔ kategori dizini güncel (' + list.length + ' kategori)');
    return;
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, text, 'utf8');
  console.log('✔ data/categories.js — ' + list.length + ' kategori: ' + list.join(', '));
}

main();
