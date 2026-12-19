// Index des épreuves Chronométrage.com courues à La Réunion (sans aucun nom de coureur).
// Sert à la recherche « Mes résultats » : la page sait ainsi quels classements lire, à la demande.
// Écrit site/data/resultats-index.json. Lancer : node scripts/index-resultats.mjs
// L'index ne fait que grandir : une épreuve vue une fois reste connue, même quand le site la retire de sa liste.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'site', 'data', 'resultats-index.json');
const UA = 'Mozilla/5.0 (compatible; forrestrun.re index des resultats; +https://forrestrun.re)';
const CH = 'https://chronometrage.com';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const execFileP = promisify(execFile);

async function get(url, json = false) {
  try {
    const { stdout } = await execFileP('curl', ['-sS', '-L', '--compressed', '-m', '40', '-A', UA, '-w', '\n%{http_code}', url], { maxBuffer: 64 << 20 });
    const i = stdout.lastIndexOf('\n'), code = +stdout.slice(i + 1), body = stdout.slice(0, i);
    await sleep(250);
    if (code === 404) return 404;
    if (code < 200 || code >= 300) return null;
    return json ? JSON.parse(body) : body;
  } catch { return null; }
}

const idx = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
idx.chrono = idx.chrono || {};      // slug -> { n, d, cals: [[idCalendrier, titre, date]] }
idx.miss = idx.miss || {};          // slug -> date du dernier essai sans succès (réessayé au bout de 30 jours)
const today = new Date().toISOString().slice(0, 10);

const home = await get(CH + '/events');
const build = home && home !== 404 ? (/"buildId":"([^"]+)"/.exec(home) || [])[1] : null;
if (!build) { console.log('Chronométrage.com injoignable : index inchangé'); process.exit(0); }
const data = p => get(`${CH}/_next/data/${build}/fr/${p}`, true);

const reu = e => /^974/.test(String(e.postal_code || '')) || e.timezone === 'Indian/Reunion' || /r[ée]union/i.test(String(e.region || '')) || e.country === 'REU';
const cand = new Set();
const lst = await data('events.json');
const evs = lst && lst !== 404 ? lst.pageProps.initialEvents.pages.flatMap(p => p.result) : [];
evs.filter(reu).forEach(e => cand.add(e.slug));

// liens présents dans la page du calendrier et chez les organisateurs
const add = txt => { for (const m of String(txt || '').matchAll(/chronometrage\.com\/(?:events|prices|eventResults|eventSubscription)\/([a-z0-9-]+)/g)) cand.add(m[1]); };
add(fs.readFileSync(path.join(ROOT, 'site', 'index.html'), 'utf8'));
add(fs.existsSync(path.join(ROOT, 'site', 'data', 'live.js')) ? fs.readFileSync(path.join(ROOT, 'site', 'data', 'live.js'), 'utf8') : '');
for (const u of ['https://www.randorunoi.com/wp-json/wp/v2/pages?per_page=50&_fields=content', 'https://chronorun974.re/wp-json/wp/v2/pages?per_page=100&_fields=content']) { const j = await get(u); if (typeof j === 'string') add(j.replace(/\\\//g, '/')); }

// éditions précédentes : même nom avec l'année d'avant
const Y = new Date().getFullYear();
for (const s of [...cand, ...Object.keys(idx.chrono)]) {
  const base = s.replace(/-\d+$/, '');
  const m = /(20\d\d)/.exec(base);
  if (m) for (let y = Y - 4; y <= Y + 1; y++) cand.add(base.replace(m[1], String(y)));
  else cand.add(base);
}

let nNew = 0;
for (const slug of cand) {
  if (idx.chrono[slug]) continue;
  const miss = idx.miss[slug];
  if (miss && (Date.parse(today) - Date.parse(miss)) < 30 * 864e5) continue;
  const j = await data(`events/${slug}.json?id=${slug}`);
  const e = j && j !== 404 && j.pageProps && j.pageProps.initialPoi;
  if (!e || !e.slug) { idx.miss[slug] = today; continue; }
  if (!reu(e)) { idx.miss[slug] = today; continue; }
  const cals = (e.jetcodes || []).filter(c => c.id_calendrier).map(c => [c.id_calendrier, String(c.title || '').trim(), String(c.event_start_date || e.start_date || '').slice(0, 10)]);
  if (!cals.length) { idx.miss[slug] = today; continue; }
  idx.chrono[slug] = { n: String(e.name || slug).trim(), d: String(e.start_date || '').slice(0, 10), cals };
  delete idx.miss[slug];
  nNew++;
}
// les épreuves à venir peuvent encore changer (courses ajoutées) : on les relit
for (const [slug, v] of Object.entries(idx.chrono)) {
  if (v.d && v.d < today) continue;
  const j = await data(`events/${slug}.json?id=${slug}`);
  const e = j && j !== 404 && j.pageProps && j.pageProps.initialPoi;
  if (e) v.cals = (e.jetcodes || []).filter(c => c.id_calendrier).map(c => [c.id_calendrier, String(c.title || '').trim(), String(c.event_start_date || e.start_date || '').slice(0, 10)]);
}

idx.maj = today;
const sorted = Object.fromEntries(Object.entries(idx.chrono).sort((a, b) => String(b[1].d).localeCompare(String(a[1].d))));
fs.writeFileSync(OUT, JSON.stringify({ maj: idx.maj, chrono: sorted, miss: idx.miss }));
console.log(`Index Chronométrage.com : ${Object.keys(sorted).length} épreuves (${nNew} nouvelles)`);
