/* Relais Forrestrun.re — Cloudflare Worker (offre gratuite)
 * Rôle : lire, à la demande d'un coureur, des pages publiques de résultats (SportPro) et un profil UTMB,
 * puis renvoyer uniquement ce qui le concerne. Rien n'est stocké ici (seul le cache de Cloudflare garde les pages publiques).
 * Routes :
 *   GET /sportpro/annee?y=2025                -> liste des épreuves adultes de l'année
 *   GET /sportpro/cherche?ids=1,2,3&nom=PAYET -> lignes des classements contenant ce nom (6 épreuves max par appel)
 *   GET /utmb?u=https://utmb.world/fr/runner/1234.prenom.nom -> UTMB Index et résultats du profil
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
  if (!out.length) for (const m of html.matchAll(/resultats\/epreuve\/(\d+)-([^/"]+)\//g)) { if (!seen.has(m[1]) && !KIDS.test(m[2])) { seen.add(m[1]); out.push({ id: m[1], s: m[2] }) } }
  return out;
}
async function cherche(ids, nom, slugs) {
  const re = nameRe(nom); if (!re) throw new Error('nom trop court');
  const res = [];
  await Promise.all(ids.map(async (id, k) => {
    const url = SP + 'resultats/epreuve/' + id + '-' + (slugs[k] || 'x') + '/';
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
        const ids = (q.get('ids') || '').split(',').filter(x => /^\d{3,6}$/.test(x)).slice(0, 6);
        const slugs = (q.get('s') || '').split(',').slice(0, 6).map(s => s.replace(/[^\w-]/g, ''));
        if (!ids.length) throw new Error('ids manquants');
        return json({ res: await cherche(ids, q.get('nom') || '', slugs) });
      }
      if (url.pathname === '/utmb') return json(await utmb(q.get('u') || ''));
      if (url.pathname === '/') return json({ ok: true, service: 'relais Forrestrun.re' });
      return json({ error: 'route inconnue' }, 404);
    } catch (e) { return json({ error: String(e.message || e) }, 400) }
  }
};
