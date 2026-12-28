// Fonctions d'analyse, sans dépendance : elles reçoivent du texte (HTML ou JSON)
// et renvoient des données. Le script update.mjs s'occupe des téléchargements.

export const strip = h => h
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/<\/(p|div|li|tr|h\d|section)>/gi, '\n')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;|&#8217;/g, "'")
  .replace(/&eacute;/g, 'é').replace(/&egrave;/g, 'è').replace(/&agrave;/g, 'à').replace(/&ecirc;/g, 'ê')
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#\d+;/g, ' ')
  .replace(/[ \t\r]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();

export const nrm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();

const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export const frDate = iso => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return (d === 1 ? '1er' : d) + ' ' + MOIS[m - 1]; };
export const eur = v => { const n = Number(v); return (Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',')) + ' €'; };
export const nb = n => Number(n).toLocaleString('fr-FR').replace(/ | /g, ' ');
const dmy = s => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(s || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
export const placesTxt = (left, cap) => {
  if (left == null || !isFinite(left)) return '—';
  if (left <= 0) return 'complet';
  return cap ? `${nb(left)} places sur ${nb(cap)}` : `${nb(left)} places`;
};
const kidRe = /marmay|marmaille|kid|enfant|jeune|benjamin|poussin|minime|baby|cadet|junior|\b0[.,]1 ?km/i;

/* ---------- SportPro ---------- */
// page « agenda » : liens des évènements
export function spEventLinks(html) {
  return [...new Set([...html.matchAll(/href="(?:https:\/\/www\.sportpro\.re\/)?\/?(courses\/\d{5}-[^"#?]+)"/g)].map(m => 'https://www.sportpro.re/' + m[1].replace(/\/?$/, '/')))];
}
// page d'un évènement : titre, date, liens des épreuves
export function spEvent(html) {
  const t = strip(html);
  const date = (/du ((?:lun|mar|mer|jeu|ven|sam|dim)\S* \d+ \S+ (\d{4}))/i.exec(t) || []);
  const title = strip((/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html) || [])[1] || '').split('\n')[0].trim();
  const eps = [...new Set([...html.matchAll(/href="\/?(courses\/epreuves\/[^"#?]+)/g)].map(m => 'https://www.sportpro.re/' + m[1].replace(/\/?$/, '/')))];
  return { title, dateTxt: date[1] || null, year: date[2] ? +date[2] : null, eps };
}
// page d'une épreuve (ou d'un évènement à épreuve unique)
export function spEpreuve(html) {
  const t = strip(html);
  const g = re => (re.exec(t) || [])[1];
  const name = strip((/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html) || [])[1] || '').split('\n')[0].trim();
  const km = parseFloat((g(/Distance : ([\d.,]+) ?km/) || '').replace(',', '.')) || null;
  const dp = parseInt(g(/Dénivelé : (\d+) ?m/) || '', 10) || null;
  const cap = parseInt(g(/Participants autorisés :\s*(\d+)/) || '', 10) || null;
  const team = parseInt(g(/Participation en équipe : de (\d+) pers/) || '', 10) || null;
  const type = g(/Type d'épreuve : ([^\n]+?)(?:Distance|\n)/) || '';
  const per = g(/Période d'inscription :\s*([^\n]+)/) || '';
  const si = t.indexOf('Inscriptions :');
  const stTxt = si >= 0 ? t.slice(si + 14, si + 120).split(/\nou |\n/)[0].trim() : '';
  let st = null, until = null, opens = null, left = null;
  if (/Ouvertes/i.test(stTxt)) { st = 'open'; until = dmy(stTxt) || dmy(per); }
  else if (/ouverture le/i.test(stTxt + ' ' + per)) { st = 'soon'; opens = dmy(stTxt) || dmy(per); }
  else if (/complet/i.test(stTxt)) st = 'full';
  else if (/fermées|clôturées/i.test(stTxt)) st = 'closed';
  else if (!stTxt && cap && /S'inscrire/.test(t)) { st = 'open'; until = dmy(per) || null; const M = /Clôture\s*:?\s*(\d{1,2})(?:er)? (janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre) (\d{4})/i.exec(t); if (M && !until) until = `${M[3]}-${String(['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'].indexOf(M[2].toLowerCase()) + 1).padStart(2, '0')}-${M[1].padStart(2, '0')}`; }
  const pl = /(\d+) places? restantes?/.exec(stTxt); if (pl) left = +pl[1];
  // tarifs : « Tarif unique35 €33 € » ou « Tarif licencié18 €16 €Tarif non licencié20 €18 € »
  const tz = (t.split('Tarifs')[1] || '').split(/Règlement|Modalités|Fichiers disponibles/)[0].replace(/Dossard jetable/g, '');
  const parts = [...tz.matchAll(/Tarif ?([^\d€]*?)\s*(\d+(?:[.,]\d+)?) ?€(?:\s*(\d+(?:[.,]\d+)?) ?€)?/g)]
    .map(m => ({ lab: m[1].trim(), a: parseFloat(m[2].replace(',', '.')), b: m[3] ? parseFloat(m[3].replace(',', '.')) : null }));
  const list = /data-i="(\d+)" data-t="(\w)" data-s="(\w+)"/.exec(html);
  return { name, km, dp, cap, team, st, until, opens, left, prices: parts, list: list ? { i: list[1], t: list[2], s: list[3] } : null, isKid: kidRe.test(name) || (km != null && km < 1), isRelay: !!team && team > 1 && (/relai/i.test(name) || /relai/i.test(type)), isRando: /rando|marche/i.test(name) };
}
export const spCountRows = html => Math.max(0, (html.match(/<tr[\s>]/gi) || []).length - 1);

/* ---------- Chronométrage.com (données __NEXT_DATA__ de /prices/<slug>) ---------- */
export function chPrices(html) {
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m) return null;
  const ir = JSON.parse(m[1]).props.pageProps.initialResults;
  if (!ir) return null;
  return {
    name: ir.name, start: ir.start_date, country: ir.country, stop: !!ir.stop_inscription, visible: ir.inscription_visible !== false,
    jets: (ir.jetcodes || []).map(j => ({ title: j.title, subs: j.nb_subscriptions, tbd: /pas encore fix/i.test(j.details || ''), prices: (j.prices || []).map(p => ({ title: p.title, price: p.price, start: p.start_date, end: p.end_date, team: p.is_teams ? p.nb_members : null, total: p.total_places ?? null, left: p.remaining_places ?? null })) }))
  };
}
export function chEventsList(html) {
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m) return [];
  const out = [];
  const walk = o => { if (o && typeof o === 'object') { if (o.slug && o.start_date && (o.country === 'REU' || /R[ée]union/i.test(o.region || ''))) out.push({ slug: o.slug, name: o.name, start: o.start_date }); for (const k in o) walk(o[k]); } };
  walk(JSON.parse(m[1]));
  return out;
}

/* ---------- Chrono Run 974 (page d'accueil) ---------- */
export function crHome(html) {
  const t = strip(html);
  return t.split('\n').map(l => /^(.+?) - [^:]*\d{4}[^:]*: ?(.+)$/.exec(l)).filter(Boolean)
    .map(m => ({ name: m[1].trim(), st: /ouvert/i.test(m[2]) ? 'open' : /complet/i.test(m[2]) ? 'full' : /venir/i.test(m[2]) ? 'soon' : null }));
}

/* ---------- Top Chrono (page d'un évènement) ---------- */
export function tcEvent(html) {
  const t = strip(html);
  const a = t.indexOf('INSCRIPTIONS & PARTICIPANTS'); if (a < 0) return null;
  const seg = t.slice(a, t.indexOf('INFOS UTILES', a) > 0 ? t.indexOf('INFOS UTILES', a) : a + 1500).split('\n');
  const out = [];
  for (let i = 0; i < seg.length - 1; i++) if (/^(COMPLET|S'inscrire)$/i.test(seg[i + 1].trim()) && !/^(Liste|COMPLET|S'inscrire)/i.test(seg[i])) out.push({ name: seg[i].trim(), full: /COMPLET/i.test(seg[i + 1]) });
  return out;
}
