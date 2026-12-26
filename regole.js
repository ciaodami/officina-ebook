/* Regole sui dati dei libri: come si chiama il file, che cosa manca, quali sono doppioni.
   Funzioni pure: non toccano né la pagina né Drive. */
const Regole = (() => {
  const pulisci = s => (s || '').trim().replace(/\s+/g, ' ');
  const elenco = s => (s || '').split(';').map(pulisci).filter(Boolean);
  const piano = s => (s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const chiaro = s => piano(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const urlato = s => /\p{L}.*\p{L}.*\p{L}.*\p{L}/u.test(s) && /\s/.test(s) && s === s.toUpperCase();
  const EST = /(\.kepub)?\.(epub|pdf)$/i, senzaEst = n => n.replace(EST, '');
  const EDIZIONE = /\s*[([](?:\p{L}+ edition|edizione \p{L}+|édition \p{L}+)[)\]]\s*$/iu;
  const IGNOTO = /^(unknown( author)?|sconosciuto|autore sconosciuto|anonymous|user|admin|utente|author|n\/?a)$/i;
  const CODA = /^(jr|sr|ii|iii|iv|ph\.?\s?d|m\.?d)\.?$/i;

  /* ---------- autore ---------- */
  /* Più autori si scrivono come li vuole il Kobo: «Pinco Pallino, Tizio Caio». Si capiscono anche «;» e «&», che altri programmi usano. */
  const pezzi = n => n.split(',').map(pulisci).filter(Boolean).reduce((r, p) => { if (CODA.test(p) && r.length) r[r.length - 1] += ', ' + p; else r.push(p); return r; }, []);
  const girato = p => p.length === 2 && (!p[0].includes(' ') || !p[1].includes(' '));
  /* «Dicker, Joël» è una persona, «Fruttero, Lucentini» sono due: lo dice solo l'ordine, che per due autori contiene «&». */
  const autori = (a, ordine) => { const l = pulisci(a).split(/\s*;\s*|\s+&\s+/), due = l.length < 2 && / & /.test(ordine); return l.flatMap(x => { const p = pezzi(x); return !due && girato(p) ? [p.join(', ')] : p; }); };
  /* «Cognome, Nome» diventa «Nome Cognome». */
  const dritto = n => { const p = pezzi(n); return girato(p) ? p[1] + ' ' + p[0] : n; };
  const unici = l => l.filter((n, i) => l.findIndex(x => chiaro(x) === chiaro(n)) === i);
  const firma = (a, ordine) => unici(autori(a, ordine).map(dritto)).join(', ');
  const primo = (a, ordine) => dritto(autori(a, ordine)[0] || '');
  /* L'ordine di più autori è «Pallino, Pinco & Caio, Tizio»: una voce per ciascuno. */
  const ordineGiusto = (a, ordine) => { const n = autori(a, ordine).length; return n < 2 || !/;/.test(ordine) && pulisci(ordine).split(' & ').filter(Boolean).length === n; };
  const chiaveAutore = (a, ordine) => chiaro(primo(a, ordine)).split(' ').sort().join(' ');
  function autoreStorto(a, ordine) {
    const l = autori(a, ordine);
    return /;|\s&\s|_|\d{3}/.test(a) || l.some(n => girato(pezzi(n)) || urlato(n)) || unici(l).length < l.length || l.length > 2 && l.every(n => !n.includes(' '));
  }

  /* ---------- titolo ---------- */
  /* Un titolo così non può finire nel nome del file: prima va corretto. */
  function titoloRotto(t, autore, nome) {
    if (!t || /_|\.(epub|pdf|docx?|indd)$|z-?lib|anna.?s archive|oceanofpdf|^[0-9a-f]{12,}/i.test(t) || /\s-\s(1[5-9]|20)\d\d\s-\s/.test(t)) return true;
    if (t === senzaEst(nome || '') && /\(|\d{5}/.test(t)) return true;
    const a = chiaro(primo(autore)), c = chiaro(t);
    return !!a && /\s[-–—]\s/.test(t) && (c.startsWith(a + ' ') || c.endsWith(' ' + a));
  }

  /* ---------- nome del file: «Titolo - Autore» ---------- */
  const sicuro = s => s.replace(/\s*:/g, '.').replace(/\s*\|\s*/g, ' - ').replace(/\s*[\\/]\s*/g, '-').replace(/["?<>*\x00-\x1f]/g, '').replace(/\.{2,}(?=\s)/g, '.').replace(/\s+/g, ' ').replace(/^[\s.-]+|[\s.-]+$/g, '');
  const corto = (s, n) => s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '').replace(/[\s.,;-]+$/, '');
  /* Nel nome del file entrano gli autori che ci stanno per intero. */
  const firmaBreve = (a, ordine) => firma(a, ordine).split(', ').reduce((r, n) => !r ? n : r.length + n.length < 98 ? r + ', ' + n : r, '');
  const nomeDa = (titolo, autore, ordine) => [corto(sicuro((titolo || '').replace(EDIZIONE, '')), 120), corto(sicuro(firmaBreve(autore, ordine)), 100)].filter(Boolean).join(' - ');
  const forma = n => n.normalize('NFC').toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ');
  const uguali = (a, b) => forma(a) === forma(b);
  const affidabile = (f, s) => !!s && !s.guasto && !!pulisci(s.autore) && !IGNOTO.test(pulisci(s.autore)) && !titoloRotto(s.titolo, s.autore, f.name);
  const estDi = f => f.name.match(EST)?.[0] || (/pdf/.test(f.mimeType) ? '.pdf' : '.epub');

  /* Il nome giusto di ogni file. Due libri uguali non possono avere lo stesso nome: dal secondo in poi c'è « (2)».
     Restano fuori quelli senza dati affidabili e quelli a cui il nome l'hai dato tu. */
  function nomi(file, scheda) {
    const r = new Map(), gruppi = new Map(), presi = new Set(), posto = f => (f.parents?.[0] || '') + '\n';
    for (const f of file) {
      const s = scheda(f);
      if (f.appProperties?.nome === 'mio' || f.capabilities?.canEdit === false || !affidabile(f, s)) { presi.add(posto(f) + forma(f.name)); continue; }
      const base = nomeDa(s.titolo, s.autore, s.ordine), e = estDi(f), k = posto(f) + forma(base + e);
      if (!gruppi.has(k)) gruppi.set(k, { base, l: [] }); gruppi.get(k).l.push({ f, e });
    }
    for (const { base, l } of gruppi.values()) {
      const conta = i => i > 1 ? `${base} (${i})` : base;
      const gia = ({ f, e }) => { for (let i = 1; i <= l.length + 9; i++) if (uguali(f.name, conta(i) + e)) return i; return 1e6; };
      l.sort((a, b) => gia(a) - gia(b) || (a.f.createdTime || '').localeCompare(b.f.createdTime || '') || a.f.id.localeCompare(b.f.id));
      let i = 1; for (const { f, e } of l) { while (presi.has(posto(f) + forma(conta(i) + e))) i++; const n = conta(i++) + e; r.set(f.id, uguali(n, f.name) ? f.name : n); }
    }
    return r;
  }

  /* ---------- che cosa non va ---------- */
  const TIPI = [['guasto', 'Non si aprono'], ['titolo', 'Titolo'], ['autore', 'Autore'], ['doppione', 'Doppioni'], ['copertina', 'Copertina'], ['genere', 'Genere'], ['editore', 'Editore'], ['data', 'Data'], ['lingua', 'Lingua'], ['trama', 'Descrizione'], ['nome', 'Nome del file']];
  const anno = d => { const y = +(/^(\d{4})/.exec(d || '') || [])[1]; return y >= 1000 && y <= new Date().getFullYear() + 2 ? y : 0; };
  const trama = d => (d || '').trim().length > 24 && /\s/.test(d.trim());
  /* Se tra i generi c'è l'autore, sono parole chiave messe dall'editore: non dicono che libro è. */
  const genereStorto = (g, a) => { const n = new Set(autori(a).flatMap(x => chiaro(x).split(' '))); return elenco(g).some(x => chiaro(x).split(' ').every(p => p.length > 2 && n.has(p))); };
  const libro = s => s?.titolo && !s.guasto ? chiaro(s.titolo.replace(EDIZIONE, '')) + '|' + chiaveAutore(s.autore, s.ordine) : '';
  /* Quello che si vede solo guardando tutta la libreria insieme. */
  function insieme(file, scheda) {
    const libri = new Map(), scritti = new Map();
    for (const f of file) {
      const s = scheda(f); if (!s) continue; const k = libro(s); if (k) libri.set(k, (libri.get(k) || 0) + 1);
      const a = autori(s.autore, s.ordine)[0]; if (a) { const c = chiaveAutore(s.autore, s.ordine); if (!scritti.has(c)) scritti.set(c, new Map()); const m = scritti.get(c); m.set(a, (m.get(a) || 0) + 1); }
    }
    return { libri, autori: scritti };
  }
  /* Ogni voce: k = tipo, t = testo, poco = informazione che manca ma non rovina il libro. */
  function problemi(f, s, tutto, nome) {
    const p = [], di = (k, t, poco) => p.push({ k, t, poco });
    if (s?.guasto) di('guasto', s.guasto);
    else if (s) {
      if (titoloRotto(s.titolo, s.autore, f.name)) di('titolo', 'Titolo da sistemare'); else if (EDIZIONE.test(s.titolo) || urlato(s.titolo)) di('titolo', 'Titolo da ripulire');
      if (!s.autore || IGNOTO.test(s.autore)) di('autore', 'Senza autore'); else if (autoreStorto(s.autore, s.ordine)) di('autore', 'Autore da sistemare'); else if (s.riunire) di('autore', s.riunire); else if (!/pdf$/i.test(f.mimeType || f.name) && !ordineGiusto(s.autore, s.ordine)) di('autore', 'Ordine degli autori da sistemare'); else if (tutto?.autori.get(chiaveAutore(s.autore, s.ordine))?.size > 1) di('autore', 'Autore scritto in più modi');
      if (tutto?.libri.get(libro(s)) > 1) di('doppione', 'Forse è un doppione');
      if (!s.cop) di('copertina', 'Senza copertina');
      if (genereStorto(s.genere, s.autore)) di('genere', 'Genere da sistemare');
      if (s.v === VERSIONE) for (const [k, ok] of [['genere', s.genere], ['editore', s.editore], ['data', anno(s.data)], ['lingua', s.lingua], ['trama', s.trama]]) if (!ok) di(k, k === 'trama' ? 'descrizione' : k, true);
    }
    if (/[|":?<>]/.test(f.name)) di('nome', 'Nome non accettato dal Kobo'); else if (nome && nome !== f.name) di('nome', 'nome del file', true);
    return p;
  }
  /* Cambia quando la scheda di un libro contiene cose nuove: quelle vecchie si rileggono da sole. */
  const VERSIONE = 4;
  return { TIPI, VERSIONE, libro, elenco, piano, chiaro, senzaEst, sicuro, nomeDa, autori, dritto, firma, autoreStorto, ordineGiusto, primo, chiaveAutore, anno, trama, nomi, insieme, problemi, uguali };
})();
