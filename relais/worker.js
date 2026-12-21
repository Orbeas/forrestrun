/* Relais Forrestrun.re — Cloudflare Worker (offre gratuite)
 * Rôle : lire, à la demande d'un coureur, des pages publiques de résultats (SportPro) et un profil UTMB,
 * puis renvoyer uniquement ce qui le concerne. Rien n'est stocké ici (seul le cache de Cloudflare garde les pages publiques).
 * Routes :
 *   GET /sportpro/annee?y=2025                -> liste des épreuves adultes de l'année
 *   GET /sportpro/cherche?ids=1,2,3&nom=PAYET -> lignes des classements contenant ce nom (6 épreuves max par appel)
 *   GET /utmb?u=https://utmb.world/fr/runner/1234.prenom.nom -> UTMB Index et résultats du profil
 *   GET /dag/cherche?ids=30996,30997&nom=PAYET -> Chronométrage.com : lignes de ces classements contenant ce nom
 *   GET /chronorun/liste                       -> Chrono Run 974 : articles « Résultats »
 *   GET /chronorun/cherche?ids=1,2&nom=PAYET   -> Chrono Run 974 : lignes des tableaux contenant ce nom
 *   GET /topchrono/liste                       -> Top Chrono : classements PDF des épreuves
 *   GET /randorun/liste                        -> Rando Run OI : classements PDF des épreuves
 *   GET /pdf?u=…                               -> un classement PDF de ces sites (lu ensuite dans le navigateur)
 */
const UA = 'Forrestrun.re-relais/1.0 (+https://forrestrun.re)';
const SP = 'https://www.sportpro.re/';
const KIDS = /marmay|marmaille|poussin|benjamin|minime|eveil|kid|enfant|nes-en|rando|\b20[01]\d-20[01]\d\b|-20[01]\d-20[01]\d-/i;

function json(o, status = 200, extra = {}) {
  return new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', ...extra } });
}
async function get(url, ttl) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'fr' }, cf: { cacheTtl: ttl, cacheEverything: true } });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
  return r.text();
}
const strip = s => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
// nom insensible aux accents et à la casse
const ACC = { a: 'aàâäá', e: 'eéèêë', i: 'iîïí', o: 'oôöó', u: 'uùûüú', c: 'cç', y: 'yÿ', n: 'nñ' };
function nameRe(nom) {
  const base = nom.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z' -]/g, '').trim();
  if (base.length < 2) return null;
  const src = [...base].map(ch => ACC[ch] ? '[' + ACC[ch] + ACC[ch].toUpperCase() + ']' : ch === ' ' || ch === '-' ? "[\\s-]" : ch === "'" ? "['’]" : '[' + ch + ch.toUpperCase() + ']').join('');
  return new RegExp('(^|[^A-Za-zÀ-ÿ])' + src + '(?=$|[^A-Za-zÀ-ÿ])', 'g');
}

async function annee(y) {
  const now = new Date().getFullYear();
  const html = await get(SP + 'resultats/?annee=' + y, y < now ? 86400 * 7 : 3600 * 6);
  const out = [], seen = new Set();
  for (const m of html.matchAll(/<tr[^>]*data-href="resultats\/epreuve\/(\d+)-([^/"]+)\/"[^>]*>([\s\S]*?)<\/tr>/g)) {
    if (seen.has(m[1]) || KIDS.test(m[2])) continue;
    const c = [...m[3].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(x => strip(x[1]));
    if (/rando|marche|marmay|marmaille|nordique/i.test((c[1] || '') + ' ' + (c[2] || ''))) continue;
    seen.add(m[1]); out.push({ id: m[1], s: m[2], d: c[0] || '', ev: c[1] || '', t: c[2] || '', km: c[3] || '', v: c[4] || '' });
  }
  // compétitions publiées d'un bloc (une seule épreuve, sans page « épreuve ») : la page de l'évènement porte le classement
  for (const m of html.matchAll(/<tr[^>]*data-href="resultats\/evenement\/(\d+)-([^/"]+)\/"[^>]*>([\s\S]*?)<\/tr>/g)) {
    const id = 'e' + m[1]; if (seen.has(id) || KIDS.test(m[2])) continue;
    const c = [...m[3].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(x => strip(x[1]));
    if (/rando|marche|marmay|marmaille|nordique/i.test((c[1] || '') + ' ' + (c[2] || '')) || /hors r[ée]union/i.test(c[4] || '')) continue;
    seen.add(id); out.push({ id, s: m[2], d: c[0] || '', ev: c[1] || '', t: c[2] && c[2] !== '—' ? c[2] : (c[1] || ''), km: c[3] || '', v: c[4] || '' });
  }
  if (!out.length) for (const m of html.matchAll(/resultats\/epreuve\/(\d+)-([^/"]+)\//g)) { if (!seen.has(m[1]) && !KIDS.test(m[2])) { seen.add(m[1]); out.push({ id: m[1], s: m[2] }) } }
  return out;
}
async function cherche(ids, nom, slugs) {
  const re = nameRe(nom); if (!re) throw new Error('nom trop court');
  const res = [];
  await Promise.all(ids.map(async (id, k) => {
    const url = SP + (id[0] === 'e' ? 'resultats/evenement/' + id.slice(1) : 'resultats/epreuve/' + id) + '-' + (slugs[k] || 'x') + '/';
    let html;
    try { html = await get(url, 86400 * 30) } catch (e) { res.push({ id, err: String(e.message || e) }); return }
    const title = ((/<title>([^<]*)<\/title>/.exec(html) || [])[1] || '').replace(/ - Courses - Sport PRO.*$/, '').replace(/^Résultats de /, '');
    const total = (html.match(/data-scratch="/g) || []).length;
    const rows = [], done = new Set();
    re.lastIndex = 0; let m;
    while ((m = re.exec(html)) && rows.length < 15) {
      const a = html.lastIndexOf('<tr', m.index), b = html.indexOf('</tr>', m.index);
      if (a < 0 || b < 0 || done.has(a) || b - a > 6000) continue;
      done.add(a);
      const tr = html.slice(a, b);
      const head = /<tr([^>]*)>/.exec(tr) || ['', ''];
      const attr = k => ((new RegExp(k + '="([^"]*)"')).exec(head[1]) || [])[1] || '';
      const cells = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(c => strip(c[1]));
      rows.push({ sc: attr('data-scratch'), sx: attr('data-sexe'), cat: attr('data-cat'), c: cells });
    }
    res.push({ id, url, title, total, rows });
  }));
  return res;
}
async function utmb(u) {
  if (!/^https:\/\/utmb\.world\/([a-z]{2}\/)?runner\/[\w.%-]+\/?$/.test(u)) throw new Error('lien UTMB attendu : https://utmb.world/fr/runner/…');
  const html = await get(u, 3600 * 12);
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error('profil UTMB illisible');
  const p = JSON.parse(m[1]).props.pageProps || {};
  const rs = ((p.results && p.results.results) || []).map(r => ({ d: r.dateIso, ev: r.eventName, ra: r.raceName, km: r.distance, dp: r.elevationGain, tm: r.time, dnf: !!r.isDnf, rg: r.rank, n: r.totalRanked, rs: r.rankGender, ns: r.totalRankedGender, ag: r.ageGroup, ra2: r.rankAgeGroup, idx: r.index, cc: r.countryCode, cat: r.piCategory }));
  return { name: p.fullname || '', ag: p.ageGroup || '', pi: p.performanceIndexes || [], results: rs };
}

/* ---------- Chronométrage.com (fichiers de classement publics du chronométreur) ---------- */
const DAG = 'https://media-dev.dag-system.com/liverank/';
async function dagFiles() {
  const t = await get(DAG + 'infos.json', 3600);
  const m = new Map();
  for (const x of t.matchAll(/\{"idCalendrier":(\d+),"filename":"(ranking_[\w.-]+\.json)"/g)) m.set(x[1], x[2]);
  return m;
}
function dagRow(o) {
  let tm = '', best = -1;
  for (const k of Object.keys(o)) { const mm = /^a_(\d+)$/.exec(k); if (mm && o[k] != null && o[k] === o.a && +mm[1] > best) { best = +mm[1]; tm = o['f_' + mm[1]] || '' } }
  if (!tm) tm = String(o.f || '').replace(/\.0+$/, '');
  return { rg: o.a || '', rs: o.b || '', rc: o.c || '', sx: o.h === 2 ? 'F' : o.h === 1 ? 'H' : '', cat: o.j || '', tm: String(tm).replace(/\.0+$/, ''), dnf: !o.a, nm: o.d || '', club: o.club || '', course: o.y || '' };
}
async function dagCherche(ids, nom) {
  const re = nameRe(nom); if (!re) throw new Error('nom trop court');
  const files = await dagFiles(), res = [];
  await Promise.all(ids.map(async id => {
    const f = files.get(id);
    if (!f) { res.push({ id, rows: [], total: 0, none: true }); return }
    let t; try { t = await get(DAG + f, 86400 * 30) } catch (e) { res.push({ id, err: String(e.message || e) }); return }
    const total = (t.match(/"a":\d+,/g) || []).length;
    const rows = [], done = new Set(); let m; re.lastIndex = 0;
    while ((m = re.exec(t)) && rows.length < 15) {
      const a = t.lastIndexOf('{"a":', m.index), b = t.indexOf('},{"a":', m.index);
      if (a < 0 || done.has(a)) continue; done.add(a);
      const end = b < 0 ? t.lastIndexOf('}') + 1 : b + 1;
      try { const o = JSON.parse(t.slice(a, end)); rows.push(dagRow(o)) } catch { }
      re.lastIndex = end;
    }
    res.push({ id, total, rows, course: rows[0] ? rows[0].course : ((/"y":"([^"]*)"/.exec(t) || [])[1] || '') });
  }));
  return res;
}

/* ---------- Chrono Run 974 (WordPress, tableaux TablePress) ---------- */
const CR = 'https://chronorun974.re/wp-json/wp/v2/';
async function crListe() {
  const out = [];
  for (let p = 1; p <= 3; p++) {
    let j; try { j = JSON.parse(await get(CR + 'posts?categories=27&per_page=100&page=' + p + '&_fields=id,date,link,title', 3600 * 6)) } catch { break }
    j.forEach(x => out.push({ id: String(x.id), d: String(x.date).slice(0, 10), t: strip(x.title.rendered || ''), url: x.link }));
    if (j.length < 100) break;
  }
  return out;
}
async function crCherche(ids, nom) {
  const re = nameRe(nom); if (!re) throw new Error('nom trop court');
  const res = [];
  await Promise.all(ids.map(async id => {
    let j; try { j = JSON.parse(await get(CR + 'posts/' + id + '?_fields=id,link,title,content', 86400 * 7)) } catch (e) { res.push({ id, err: String(e.message || e) }); return }
    const c = j.content.rendered || '', tables = [];
    for (const tm of c.matchAll(/<table[\s\S]*?<\/table>/g)) {
      const tb = tm[0], before = c.slice(Math.max(0, tm.index - 1500), tm.index);
      const hs = [...before.matchAll(/<(h[1-6]|strong|caption)[^>]*>([\s\S]*?)<\/\1>/g)].map(x => strip(x[2])).filter(x => x && !/^(date|format|statut|maj|contact)|statut|➡|🗓|💡/i.test(x));
      const cap = strip(((/<caption[^>]*>([\s\S]*?)<\/caption>/.exec(tb)) || [])[1] || '') || hs[hs.length - 1] || '';
      const head = [...((/<thead[\s\S]*?<\/thead>/.exec(tb) || [''])[0]).matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(x => strip(x[1]));
      const trs = [...tb.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(x => x[1]).filter(x => /<td/.test(x));
      const rows = [];
      for (const tr of trs) { re.lastIndex = 0; if (re.test(strip(tr))) rows.push([...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(x => strip(x[1]))); if (rows.length >= 10) break }
      tables.push({ cap, head, total: trs.length, rows });
    }
    res.push({ id, url: j.link, title: strip(j.title.rendered || ''), tables: tables.filter(t => t.rows.length).concat(tables.length ? [] : []), n: tables.length });
  }));
  return res;
}

/* ---------- Top Chrono et Rando Run OI : classements publiés en PDF ---------- */
const NOTRUN = /vtt|cycl|velo|v[ée]lo|xco|enduro|\bgp\b|gp-|bike|mtb|fitness|hybrid|swim|contre-la-montre|clm|maurice|mauritius|ebene|rodrigues|tropical-fit|battle|kalla|port-louis|anahita|moris|songes|iqeq|usep|trjv|etoile|triathlon|tri3|duathlon|chrono-du-vco|takamaka|championnat-regional/i;
const NOTCLT = /d[ée]tail|detalle|meilleur|enfant|marmaille|usep|vtt|clmi|bike|equipe|[ée]quipe|categorie/i;
async function tcListe() {
  const out = [];
  for (let p = 1; p <= 4; p++) {
    let j; try { j = JSON.parse(await get('https://www.topchrono.run/wp-json/wp/v2/pages?per_page=100&page=' + p + '&_fields=slug,link,date,title,content', 3600 * 6)) } catch { break }
    for (const x of j) {
      if (NOTRUN.test(x.slug)) continue;
      const c = x.content.rendered || '';
      const i = c.indexOf('<section class="tc-event-section tc-event-results"');
      const zone = i >= 0 ? c.slice(i, c.indexOf('</section>', i) + 1 || i + 4000) : '';
      const pdfs = [...zone.matchAll(/href="(https:\/\/www\.topchrono\.run\/wp-content\/uploads\/[^"]+\.pdf)"/g)].map(m => m[1]);
      for (const u of new Set(pdfs)) {
        if (/reglement|r%c3%a8glement|programme|itineraire|communique|parcours/i.test(u) || NOTCLT.test(decodeURIComponent(u.split('/').pop()))) continue;
        const dm = /\/(20\d\d)-(\d\d)-(\d\d)-/.exec(u), ym = /-(20\d\d)\/?$/.exec(x.slug);
        out.push({ u, t: strip(x.title.rendered || x.slug), d: dm ? dm[1] + '-' + dm[2] + '-' + dm[3] : (ym ? ym[1] : String(x.date).slice(0, 4)), page: x.link, f: decodeURIComponent(u.split('/').pop()).replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ') });
      }
    }
    if (j.length < 100) break;
  }
  return out;
}
const RRO = { 'cilaos-women-trail': 'Cilaos Women Trail', 'raid-974-et-semi-raid-974': 'Raid 974', 'cimasarun': 'Cimasarun', 'mafate-trail-tour': 'Mafate Trail Tour', 'trail-des-masters': 'Trail des Masters' };
async function rroListe() {
  const out = [], seen = new Set();
  let j; try { j = JSON.parse(await get('https://www.randorunoi.com/wp-json/wp/v2/pages?slug=' + Object.keys(RRO).join(',') + '&_fields=slug,link,content', 3600 * 6)) } catch (e) { throw new Error('Rando Run OI injoignable') }
  for (const x of j) {
    const c = (x.content.rendered || '').replace(/%3A/gi, ':').replace(/%2F/gi, '/');
    for (const m of c.matchAll(/(https:\/\/www\.randorunoi\.com\/wp-content\/uploads\/(20\d\d)\/\d\d\/([^"'|\s]+?\.pdf))/g)) {
      const u = m[1]; if (seen.has(u) || !/class|resul|scratch|cwt|cswt|semi|raid|relais|mt|master/i.test(m[3]) || /parcours|reglement|r[eè]glement|plan|profil|horaire|marmaille/i.test(m[3])) continue;
      seen.add(u);
      const fy = /(20\d\d)/.exec(m[3]), y2 = /(?:^|[^0-9])(1[6-9]|2[0-9])(?:[^0-9]|$)/.exec(m[3].replace(/\.pdf$/i, ''));
      out.push({ u, t: RRO[x.slug] || x.slug, d: fy ? fy[1] : (y2 ? '20' + y2[1] : m[2]), page: x.link, f: m[3].replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ') });
    }
  }
  return out;
}
const PDF_OK = /^https:\/\/(www\.randorunoi\.com|www\.topchrono\.run|chronorun974\.re)\/wp-content\/uploads\/[\w\/%.,()+-]+\.pdf$/i;
async function pdf(u) {
  if (!PDF_OK.test(u)) return json({ error: 'adresse de PDF non prise en charge' }, 400);
  const r = await fetch(u, { headers: { 'User-Agent': UA }, cf: { cacheTtl: 86400 * 30, cacheEverything: true } });
  if (!r.ok) return json({ error: 'HTTP ' + r.status }, 502);
  return new Response(r.body, { headers: { 'Content-Type': 'application/pdf', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=86400' } });
}

export default {
  async fetch(req) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Max-Age': '86400' } });
    if (req.method !== 'GET') return json({ error: 'GET seulement' }, 405);
    const url = new URL(req.url), q = url.searchParams;
    try {
      if (url.pathname === '/sportpro/annee') {
        const y = +q.get('y'); if (!(y >= 2010 && y <= 2100)) throw new Error('année invalide');
        return json({ y, ep: await annee(y) });
      }
      if (url.pathname === '/sportpro/cherche') {
        const ids = (q.get('ids') || '').split(',').filter(x => /^e?\d{3,6}$/.test(x)).slice(0, 6);
        const slugs = (q.get('s') || '').split(',').slice(0, 6).map(s => s.replace(/[^\w-]/g, ''));
        if (!ids.length) throw new Error('ids manquants');
        return json({ res: await cherche(ids, q.get('nom') || '', slugs) });
      }
      const ids = (q.get('ids') || '').split(',').filter(x => /^\d{2,7}$/.test(x)).slice(0, 6);
      if (url.pathname === '/dag/cherche') { if (!ids.length) throw new Error('ids manquants'); return json({ res: await dagCherche(ids, q.get('nom') || '') }) }
      if (url.pathname === '/chronorun/liste') return json({ ev: await crListe() });
      if (url.pathname === '/chronorun/cherche') { if (!ids.length) throw new Error('ids manquants'); return json({ res: await crCherche(ids, q.get('nom') || '') }) }
      if (url.pathname === '/topchrono/liste') return json({ ev: await tcListe() });
      if (url.pathname === '/randorun/liste') return json({ ev: await rroListe() });
      if (url.pathname === '/pdf') return await pdf(q.get('u') || '');
      if (url.pathname === '/utmb') return json(await utmb(q.get('u') || ''));
      if (url.pathname === '/') return json({ ok: true, service: 'relais Forrestrun.re' });
      return json({ error: 'route inconnue' }, 404);
    } catch (e) { return json({ error: String(e.message || e) }, 400) }
  }
};
