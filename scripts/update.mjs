// Mise à jour quotidienne des inscriptions : statut, tarifs, places restantes, relais.
// Sources : SportPro, Chronométrage.com, Alékour, UTOI Inscriptions, Top Chrono, Chrono Run 974.
// Écrit site/data/live.js (window.LIVE = {...}), lu par la page avant son script principal.
// Lancer : node scripts/update.mjs   (Node 18 ou plus, aucune dépendance)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from './parsers.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'site');
const OUT = path.join(SITE, 'data', 'live.js');
const YEAR = 2027;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 calendrier-courses-974';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = [];
const note = s => { log.push(s); console.log(s); };

// téléchargement via curl (présent sur les machines GitHub) : certains sites refusent le client HTTP de Node
const execFileP = promisify(execFile);
async function get(url, json = false) {
  for (let k = 0; k < 3; k++) {
    try {
      const { stdout } = await execFileP('curl', ['-sS', '-L', '--compressed', '-m', '40', '-A', UA, '-H', 'Accept: ' + (json ? 'application/json' : 'text/html,*/*'), '-w', '\n%{http_code}', url], { maxBuffer: 64 << 20 });
      const i = stdout.lastIndexOf('\n'), code = +stdout.slice(i + 1), body = stdout.slice(0, i);
      if (code < 200 || code >= 300) throw new Error('HTTP ' + code);
      await sleep(300);
      return json ? JSON.parse(body) : body;
    } catch (e) { if (k === 2) { note(`échec ${url} : ${String(e.message).split('\n')[0]}`); return null; } await sleep(2000 * (k + 1)); }
  }
}

/* ---------- courses de la page (nom + date) pour faire le lien avec les plateformes ---------- */
const html = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
const RAW = html.split('const RAW=`')[1].split('`')[0];
const RACES = RAW.split('\n').map(l => { const [d, d2, , , , n] = l.split(';'); return { n, d: d[0] === 'M' ? null : `${YEAR}-${d}`, d2: d2 ? `${YEAR}-${d2}` : null, m: d[0] === 'M' ? +d.slice(1) : +d.slice(0, 2) }; });
const STOP = new Set('de la le les des du d l et en a au aux 2027 2026 trail course courses foulees edition the of by sur run'.split(' '));
const toks = s => P.nrm(s).split(' ').filter(w => w.length > 1 && !STOP.has(w));
const dayDiff = (a, b) => Math.abs((new Date(a) - new Date(b)) / 864e5);
function match(name, iso) {
  const tk = toks(name); let best = null, bs = 0;
  for (const r of RACES) {
    let s = 0; const rt = toks(r.n);
    for (const w of tk) if (rt.some(x => x === w || (w.length > 4 && x.startsWith(w.slice(0, 5))))) s += 1;
    if (iso && r.d) { const dd = dayDiff(iso.slice(0, 10), r.d); if (dd <= 1) s += 2; else if (dd > 3 && !(r.d2 && iso.slice(0, 10) <= r.d2 && iso.slice(0, 10) >= r.d)) s -= 3; }
    if (s > bs) { bs = s; best = r; }
  }
  return bs >= 3 ? best.n : null;
}

/* ---------- correspondances connues (prioritaires sur la recherche automatique) ---------- */
const MAP = {
  sportpro: { '02205': 'ATP Urban Trail', '02208': 'ATP Urban Trail', '02212': 'Relais du Volcan', '02198': 'Foulées de la Côte Ouest', '02181': 'Foulées du CFG', '02204': 'Foulées nocturnes des Berges de la Rivière-du-Mât', '02191': 'Festi Trail de Saint-Leu', '02213': 'Course des Amoureux', '02209': 'Foulées des Amoureux', '02200': 'Ensemb mon Zézèr', '02203': "Bois-d'Olives Urban Trail", '02219': 'Foulées de la Plaine-des-Palmistes', '02207': 'Foulées de la Pointe', '02215': 'Verticale de la Fenêtre aux Makes', '02218': 'Nocturne de Saint-Paul', '02211': '5 et 10 km de Saint-André', '02210': 'Trail des Agriculteurs', '02217': 'Ronde de Cilaos', '02201': 'Trail des Ananas', '02216': 'Trail de Minuit', '02192': 'Km des Photographes', '02189': null, '02197': null },
  chrono: { traildelacrete2027: 'Trail de la Crête', 'trailscleroseenplaques-2': 'Trail de la Sclérose en Plaques', lesfouleesdeladh2027: ['Semi-marathon de l\'ADH', '10 km de l\'ADH'], lesfouleesnocturnesdelasaintjo2027: 'Foulées nocturnes de la Saint-Jo', raid9742027: 'Raid et Semi-Raid 974' },
  alekour: { 'grand-trail-de-louest': "Grand Trail de l'Ouest - GTO" },
  utoiEvent: { 'ultra-trail-des-geants': 'UTOI – Ultra-Trail des Géants' },
  topchrono: { 'https://www.topchrono.run/evenements/la-boucle-infernale-2027/': 'La Boucle Infernale' },
  // sites officiels : on regarde seulement si la page affiche « Complet »
  complet: { 'https://traildesanglais.re/': 'Trail des Anglais' }
};
const LIVE = { updated: new Date().toISOString(), races: {}, unmatched: [], log };
const RANK = { open: 3, soon: 2, full: 1 };
const put = (name, o) => {
  if (!name) return; const cur = LIVE.races[name];
  if (!cur) { LIVE.races[name] = o; return; }
  // même course vue plusieurs fois (épreuves séparées) : on cumule les lignes et on garde le meilleur statut
  for (const k of ['tx', 'rel']) if (o[k]) cur[k] = (cur[k] || []).concat(o[k]);
  if (o.st && (RANK[o.st] || 0) > (RANK[cur.st] || 0)) { cur.st = o.st; if (o.sl) cur.sl = o.sl; if ('sd' in o) cur.sd = o.sd; }
  for (const k in o) if (!(k in cur)) cur[k] = o[k];
};
const pricePhrase = list => { // list : [{lab, price, team}] (sans enfants) -> {p, p2}
  const solo = list.filter(x => !x.team && x.price > 0);
  const all = (solo.length ? solo : list.filter(x => x.price > 0));
  if (!all.length) return {};
  const v = [...new Set(all.map(x => x.price))].sort((a, b) => a - b);
  const rest = list.filter(x => x.price > 0 && (x.price !== v[0] || x.team));
  const p2 = rest.length > 3 ? `jusqu'à ${P.eur(Math.max(...v))} en solo` : rest.map(x => `${x.lab} ${P.eur(x.price)}${x.team ? ' par équipe' : ''}`).join(', ');
  return { p: (v.length > 1 ? 'dès ' : '') + P.eur(v[0]), p2: p2 || undefined };
};

/* ---------- SportPro ---------- */
async function sportpro() {
  const home = await get('https://www.sportpro.re/courses/'); if (!home) return;
  for (const url of P.spEventLinks(home)) {
    const id = (/courses\/(\d{5})-/.exec(url) || [])[1];
    const h = await get(url); if (!h) continue;
    const ev = P.spEvent(h); if (ev.year !== YEAR) continue;
    let name = id in MAP.sportpro ? MAP.sportpro[id] : null;
    const eps = [];
    for (const u of (ev.eps.length ? ev.eps : [null])) {
      const hh = u ? await get(u) : h; if (!hh) continue;
      const e = P.spEpreuve(hh);
      if (e.list && e.left == null && e.cap) { const l = await get(`https://www.sportpro.re/liste-inscrits.php?&i=${e.list.i}&t=${e.list.t}&s=${e.list.s}`); if (l) { const n = P.spCountRows(l); if (n <= e.cap) e.left = e.cap - n; } }
      eps.push(e);
    }
    if (!(id in MAP.sportpro)) name = match(ev.title, frToIso(ev.dateTxt)) || null;
    if (!name) { if (!(id in MAP.sportpro)) LIVE.unmatched.push({ source: 'SportPro', title: ev.title, date: ev.dateTxt, url }); continue; }
    const main = eps.filter(e => !e.isKid);
    const sts = main.map(e => e.st).filter(Boolean);
    const o = { reg: url, rl: 'SportPro', pe: 1 };
    if (sts.includes('open')) { o.st = 'open'; const u2 = main.map(e => e.until).filter(Boolean).sort().pop(); if (u2) o.sl = `jusqu'au ${P.frDate(u2)}`; }
    else if (sts.includes('soon')) { o.st = 'soon'; o.sd = main.map(e => e.opens).filter(Boolean).sort()[0] || null; o.sl = o.sd ? `ouverture le ${P.frDate(o.sd)}` : 'ouverture à venir'; }
    else if (main.length && main.every(e => e.cap && e.left === 0)) o.st = 'full';
    const pl = main.filter(e => e.prices.length).map(e => ({ lab: e.name.replace(/\s+-\s+.*$/, '') || e.name, price: e.prices[0].a, team: null }));
    Object.assign(o, pricePhrase(pl.filter(x => !/rando|marche/i.test(x.lab))));
    o.tx = main.map(e => [e.name + (e.km ? ` · ${String(e.km).replace('.', ',')} km` : ''), e.prices.map(p => `${p.lab && !/unique/i.test(p.lab) ? p.lab + ' ' : ''}${P.eur(p.a)}${p.b != null && p.b !== p.a ? ` (ou ${P.eur(p.b)})` : ''}`).join(', ') || '—', e.st === 'soon' ? 'ouverture à venir' : P.placesTxt(e.left, e.cap)]);
    const rel = main.filter(e => e.isRelay).map(e => [e.name, e.team, e.prices[0] ? P.eur(e.prices[0].a) + ' par relayeur' : '']);
    if (rel.length && rel.every(r => r[2])) o.rel = rel;
    put(name, o);
  }
}

/* ---------- Chronométrage.com ---------- */
async function chrono() {
  const slugs = new Set(Object.keys(MAP.chrono));
  for (const k of ['974', 'reunion']) { const h = await get('https://chronometrage.com/events?keywords=' + k); if (h) for (const e of P.chEventsList(h)) if (e.start.startsWith(String(YEAR))) slugs.add(e.slug); }
  for (const slug of slugs) {
    const h = await get('https://chronometrage.com/prices/' + slug); if (!h) continue;
    const d = P.chPrices(h); if (!d || !String(d.start).startsWith(String(YEAR))) continue;
    let names = MAP.chrono[slug] || match(d.name, d.start);
    if (!names) { LIVE.unmatched.push({ source: 'Chronométrage.com', title: d.name, date: d.start.slice(0, 10), url: 'https://chronometrage.com/prices/' + slug }); continue; }
    const now = new Date(), rows = [], pl = [], rel = [];
    let anyOpen = false, nextOpen = null, tbd = false;
    for (const j of d.jets) for (const p of j.prices) {
      const lab = p.title || j.title, st = new Date(p.start), en = new Date(p.end);
      const live = now >= st && now <= en, later = now < st;
      if (live) anyOpen = true; if (later) { if (j.tbd) tbd = true; else if (!nextOpen || p.start < nextOpen) nextOpen = p.start; }
      rows.push([lab, P.eur(p.price) + (p.team ? ` par équipe de ${p.team}` : '') + (live && p.end ? `, jusqu'au ${P.frDate(p.end)}` : ''), later ? 'ouverture à venir' : P.placesTxt(p.left, p.total)]);
      pl.push({ lab, price: p.price, team: p.team });
      if (p.team && p.team > 1) rel.push([lab, p.team, P.eur(p.price) + ' par équipe']);
    }
    const o = { reg: 'https://chronometrage.com/prices/' + slug, rl: 'Chronométrage.com', pe: 1, tx: rows.length ? rows : undefined };
    if (anyOpen && !d.stop) { o.st = 'open'; const ends = d.jets.flatMap(j => j.prices.filter(p => new Date(p.end) >= now).map(p => p.end)).sort(); if (ends.length) o.sl = `jusqu'au ${P.frDate(ends.pop())}`; if (d.jets.every(j => j.prices.every(p => p.left === 0))) o.st = 'full'; }
    else if (nextOpen || tbd || !rows.length) { o.st = 'soon'; o.sd = tbd ? null : (nextOpen ? nextOpen.slice(0, 10) : null); o.sl = o.sd ? `ouverture le ${P.frDate(o.sd)}` : 'ouverture à venir'; }
    Object.assign(o, pricePhrase(pl.filter(x => !/rando/i.test(x.lab))));
    if (rel.length) o.rel = rel;
    for (const n of [].concat(names)) put(n, o);
  }
}

/* ---------- Alékour ---------- */
async function alekour() {
  const j = await get('https://api.alekour.re/api/public/events?limit=100', true); if (!j) return;
  for (const e of j.data || []) {
    if (!String(e.date).startsWith(String(YEAR)) && !String(e.endDate || '').startsWith(String(YEAR))) continue;
    const name = MAP.alekour[e.slug] || match(e.name, e.date);
    if (!name) { LIVE.unmatched.push({ source: 'Alékour', title: e.name, date: String(e.date).slice(0, 10), url: 'https://alekour.re/evenements/' + e.slug }); continue; }
    const dj = await get('https://api.alekour.re/api/public/events/' + e.slug, true); const ev = dj && (dj.data || dj); if (!ev) continue;
    const now = new Date();
    const o = { reg: 'https://alekour.re/evenements/' + e.slug, rl: 'Alékour', pe: 1 };
    const open = new Date(e.registrationOpenAt), close = new Date(e.registrationCloseAt);
    if (now < open) { o.st = 'soon'; o.sd = e.registrationOpenAt.slice(0, 10); o.sl = `ouverture le ${P.frDate(o.sd)}`; }
    else if (now <= close) { o.st = 'open'; o.sl = `jusqu'au ${P.frDate(e.registrationCloseAt)}`; }
    const races = (ev.races || []).filter(r => !kid(r.name));
    const tx = [], pl = [], rel = [];
    for (const r of races) {
      const team = r.format === 'relay' ? (r.teamSize || r.maxTeamSize) : null;
      const price = r.format === 'relay' && !r.price ? null : r.price;
      const eb = r.earlyBirdPrice && r.earlyBirdDeadline && new Date(r.earlyBirdDeadline) > now ? r.earlyBirdPrice : null;
      const ptxt = price == null ? '—' : (eb && eb !== price ? `${P.eur(eb)}, puis ${P.eur(price)} après le ${P.frDate(r.earlyBirdDeadline)}` : P.eur(price)) + (team ? ' par équipe' : '');
      const sh = r.sharedCapacity || {}, cap = (sh.group && sh.group.maxCapacity) || r.maxCapacity || null;
      const left = sh.spotsLeft != null ? sh.spotsLeft : (cap != null && r.registrationCount != null ? cap - r.registrationCount : null);
      const ptxt2 = price == null ? 'voir le site' : ptxt;
      tx.push([`${r.name} · ${String(r.distance).replace('.', ',')} km${team ? ` · équipe de ${team}` : ''}`, ptxt2, r.registrationsClosed ? 'fermé' : sh.full ? 'complet' : P.placesTxt(left, cap) + (sh.group && left != null && left > 0 ? ' (places partagées)' : '')]);
      if (price) pl.push({ lab: r.name, price: eb || price, team });
      if (team) rel.push([r.name, team, price ? P.eur(price) + ' par équipe' : '']);
    }
    if (tx.length) o.tx = tx;
    Object.assign(o, pricePhrase(pl));
    if (rel.length && rel.every(r => r[2])) o.rel = rel;
    put(name, o);
  }
}
const MO = ['janvier','fevrier','mars','avril','mai','juin','juillet','aout','septembre','octobre','novembre','decembre'];
function frToIso(t) { const m = /(\d+) (\S+) (\d{4})/.exec(P.nrm(t || '')); if (!m) return null; const i = MO.indexOf(m[2]); return i < 0 ? null : `${m[3]}-${String(i + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
const kid = n => /marmay|marmaille|kid|enfant/i.test(n);

/* ---------- UTOI Inscriptions ---------- */
async function utoi() {
  const j = await get('https://api.utoi-inscriptions.com/api/races?includeFinished=false&page=1&perPage=100', true); if (!j) return;
  const by = {};
  for (const r of (j.data && j.data.items) || []) {
    if (!String(r.startAt).startsWith(String(YEAR))) continue;
    let name = MAP.utoiEvent[r.event.slug];
    if (!name) { const c = RACES.filter(x => /UTOI/.test(x.n) && x.d && dayDiff(x.d, r.startAt.slice(0, 10)) <= 1); name = c.length ? c[0].n : match(r.event.name, r.startAt); }
    if (!name) { LIVE.unmatched.push({ source: 'UTOI', title: r.event.name + ' / ' + r.name, date: r.startAt.slice(0, 10), url: 'https://www.utoi-inscriptions.com/courses/' + r.slug }); continue; }
    (by[name] = by[name] || []).push(r);
  }
  for (const [name, rs] of Object.entries(by)) {
    const team = r => r.format === 'RELAY' ? r.relayLegCount : null;
    const o = { reg: 'https://www.utoi-inscriptions.com/courses', rl: 'UTOI Inscriptions', pe: 1 };
    o.st = rs.some(r => r.status === 'OPEN') ? 'open' : rs.every(r => r.status === 'FULL' || r.seatsLeft === 0) ? 'full' : rs.some(r => /SOON|UPCOMING|NOT_OPEN/.test(r.status)) ? 'soon' : undefined;
    // clôture propre à chaque épreuve (heure de La Réunion) ; si elles diffèrent, chaque ligne porte la sienne
    const closes = r => r.status === 'OPEN' && r.countdown && r.countdown.kind === 'REGISTRATION_CLOSES' && r.countdown.target ? new Date(new Date(r.countdown.target).getTime() + 4 * 3600e3).toISOString() : null;
    const ends = [...new Set(rs.map(closes).filter(Boolean).map(x => x.slice(0, 10)))].sort();
    if (o.st === 'open' && ends.length) o.sl = ends.length > 1 ? `clôture entre le ${P.frDate(ends[0])} et le ${P.frDate(ends[ends.length - 1])} selon l'épreuve` : `jusqu'au ${P.frDate(ends[0])}`;
    o.tx = rs.map(r => [`${r.name.trim()} · ${String(+r.distanceKm).replace('.', ',')} km${team(r) ? ` · relais à ${team(r)}` : ''}`, P.eur(r.price / 100) + (team(r) ? ' par équipe' : '') + (ends.length > 1 && closes(r) ? `, jusqu'au ${P.frDate(closes(r))}` : ''),r.status === 'CLOSED' ? 'fermé' : P.placesTxt(r.seatsLeft, r.publicSeats)]);
    Object.assign(o, pricePhrase(rs.map(r => ({ lab: r.name.trim(), price: r.price / 100, team: team(r) }))));
    const rel = rs.filter(team).map(r => [r.name.trim(), team(r), P.eur(r.price / 100) + ' par équipe']);
    if (rel.length) o.rel = rel;
    put(name, o);
  }
}

/* ---------- Top Chrono ---------- */
async function topchrono() {
  for (const [url, name] of Object.entries(MAP.topchrono)) {
    const h = await get(url); if (!h) continue;
    const f = P.tcEvent(h); if (!f || !f.length) continue;
    const full = f.filter(x => x.full).map(x => x.name.replace(/^.*[–-]\s*/, '').toLowerCase());
    const o = { st: f.every(x => x.full) ? 'full' : 'open' };
    if (full.length && o.st === 'open') o.sl = `${full.join(', ')} complet`;
    put(name, o); if (o.sl) LIVE.races[name].sl = o.sl; if (o.st === 'full') LIVE.races[name].st = 'full';
  }
}

/* ---------- Chrono Run 974 : statut seulement, si aucune autre source ---------- */
async function chronorun() {
  const h = await get('https://chronorun974.re/'); if (!h) return;
  for (const c of P.crHome(h)) {
    const name = match(c.name, null); if (!name || !c.st) continue;
    if (LIVE.races[name] && LIVE.races[name].st) continue;
    put(name, { st: c.st, ...(c.st === 'soon' ? { sd: null, sl: 'ouverture à venir sur Chrono Run 974' } : {}) });
  }
}

async function complets() {
  for (const [url, name] of Object.entries(MAP.complet)) {
    const h = await get(url); if (!h) continue;
    if (/\bcomplet\b/i.test(P.strip(h))) put(name, { st: 'full' });
  }
}

for (const [k, f] of Object.entries({ sportpro, chrono, alekour, utoi, topchrono, complets, chronorun })) {
  try { await f(); note(`${k} : ok`); } catch (e) { note(`${k} : erreur ${e.message}`); }
}
// on ne garde que des valeurs définies
for (const v of Object.values(LIVE.races)) for (const k in v) if (v[k] === undefined) delete v[k];
fs.mkdirSync(path.dirname(OUT), { recursive: true });
const prev = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
const body = JSON.stringify(LIVE, null, 1);
// garde-fou : si presque rien n'a été lu (sites injoignables), on conserve les données de la veille
if (Object.keys(LIVE.races).length < 5 && prev) { console.log('Trop peu de données lues : fichier de la veille conservé.'); process.exit(0); }
fs.writeFileSync(OUT, `/* Généré automatiquement par scripts/update.mjs, ne pas modifier à la main */\nwindow.LIVE=${body};\n`);
console.log(`${Object.keys(LIVE.races).length} courses mises à jour, ${LIVE.unmatched.length} non reconnues.`);
