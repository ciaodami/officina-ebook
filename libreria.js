/* Libreria: la cartella di Google Drive, sempre in vista. Da qui si aprono i libri e qui tornano, corretti. */
{
  const O = Officina, D = Drive, R = Regole, { M, $, el, mem, peso, num, iOS, DB, avviso, chiedi, spiega } = O;
  const inHome = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const { senzaEst, piano } = R;

  let cartella = mem.get('cartella'), file = [], schede = new Map(), cerca = '', solo = 'tutti', tipo = '', ordine = mem.get('ordine') || 'autore', ultimo = 0, scorri = 0, errore = '';
  const icone = new Map();

  /* Una scheda vale se il file non è cambiato e se contiene tutte le informazioni che oggi servono. */
  const fresca = f => { const s = schede.get(f.id); return s?.ver === f.ver && s.v === R.VERSIONE; };
  const nomiGiusti = () => R.nomi(file, f => fresca(f) ? schede.get(f.id) : null);

  /* ---------- sul Kobo o no ---------- */
  /* Drive non lo sa: il segno lo mette l'utente dopo aver sincronizzato, oppure arriva dal registro del Kobo collegato col cavo.
     Vale per la versione del file che c'era allora: se il libro cambia, sul Kobo c'è ancora quella di prima. */
  const statoKobo = f => { const k = f?.appProperties?.kobo; return !k ? 'no' : k === f.ver ? 'si' : 'prima'; };
  const segnati = () => file.some(f => f.appProperties?.kobo), letto = f => { const n = f.appProperties?.letto; return n == null ? '' : +n === 100 ? 'finito' : +n ? `letto al ${n}%` : 'da leggere'; };
  const SPUNTA = { si: 'M5 12.5l4.500 4.500L19 7.500', prima: 'M20 12a8 8 0 1 1-2.500-5.800M20 3.500V8h-4.500' };
  function icona(k) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); for (const [a, v] of Object.entries({ viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(a, v); p.setAttribute('d', SPUNTA[k]); s.append(p); return s; }
  const TESTO = { si: 'Sul Kobo', prima: 'Da riscaricare', no: 'Non ancora' };
  const bollo = f => { const k = statoKobo(f); return el('span', { className: 'kobo ' + k }, k === 'no' ? null : icona(k), TESTO[k]); };
  const bollino = f => { const k = statoKobo(f); return k === 'no' ? null : el('span', { className: 'kobo ' + k, title: TESTO[k] }, icona(k)); };

  /* ---------- fumetti ---------- */
  /* Di un fumetto valgono serie, numero e titolo scritti nel nome del file, perché è quello che mostra il Kobo. */
  const formatoDi = n => /\.(cbr|cbz|pdf)$/i.exec(n)?.[1].toUpperCase() || 'EPUB';
  const quantiDi = l => { const f = l.filter(v => v.fum).length, b = l.length - f; return [b || !f ? num(b, 'libro', 'libri') : '', f ? num(f, 'fumetto', 'fumetti') : ''].filter(Boolean).join(' e '); };

  /* ---------- griglia ---------- */
  const immagine = (id, blob) => { if (!blob) return null; const v = icone.get(id); if (v?.blob === blob) return v.url; if (v) URL.revokeObjectURL(v.url); const url = URL.createObjectURL(blob); icone.set(id, { blob, url }); return url; };
  const figura = (f, b, s) => b ? b.vista?.url || b.orig?.url || immagine('b' + b.id, b.mini) : s?.mini ? immagine(f.id, s.mini) : null;
  const segnoDi = b => b && O.daSalvare(b) ? (b.esempio ? 'Libro di esempio' : b.drive ? 'Modifiche da salvare' : 'Da aggiungere a Drive') : '';
  function tessera({ f, b, s, titolo, autore, note, fum }) {
    const u = figura(f, b, s), gravi = note.filter(x => !x.poco), formato = formatoDi(f?.name || b?.nome);
    const segno = segnoDi(b);
    const t = el('button', { type: 'button', className: 'tess' + (segno ? ' lavoro' : ''), onclick: () => apriVoce(f, b, t) },
      el('span', { className: 'cop' }, u ? el('img', { src: u, alt: '', loading: 'lazy', decoding: 'async' }) : el('span', { className: 'vuota' + (f && !s ? ' attesa' : '') }, el('b', { textContent: titolo })), formato !== 'EPUB' ? el('i', { textContent: formato }) : null, f ? bollino(f) : null),
      el('b', { textContent: titolo }), el('small', { textContent: fum ? autore || O.pagineDi(s?.pagine) : autore || 'Autore mancante' }), segno || gravi.length ? el('em', { textContent: segno || gravi[0].t + (gravi.length > 1 ? ` +${gravi.length - 1}` : '') }) : null);
    if (f) t.dataset.id = f.id;
    return t;
  }
  /* Riga dell'elenco: qui contano i dati, quindi si vedono quelli che ci sono e quelli che mancano. */
  const nomiLingue = (() => { try { return new Intl.DisplayNames('it', { type: 'language' }); } catch { return null; } })();
  const lingua = l => { try { return nomiLingue?.of(l.split('-')[0]) || l; } catch { return l; } };
  function riga({ f, b, s, titolo, autore, ordine, note, fum }, extra) {
    const u = figura(f, b, s), segno = segnoDi(b), gravi = note.filter(x => !x.poco).map(x => x.t), no = note.filter(x => x.poco && x.k !== 'nome').map(x => x.t), m = b?.meta;
    const dati = m && O.daSalvare(b) ? [m.publisher, O.pagineDi(b.core?.fogli || s?.pagine), m.tags, R.anno(m.date), m.lang && lingua(m.lang)] : s ? [s.editore, O.pagineDi(s.pagine), s.genere, R.anno(s.data), s.lingua && lingua(s.lingua)] : [];
    const t = el('button', { type: 'button', className: 'voce' + (segno ? ' lavoro' : ''), onclick: () => apriVoce(f, b, t) },
      el('span', { className: 'cop' }, u ? el('img', { src: u, alt: '', loading: 'lazy', decoding: 'async' }) : el('span', { className: 'vuota' + (f && !s ? ' attesa' : '') })),
      el('b', { textContent: titolo }), f && solo !== 'kobo' && segnati() ? bollo(f) : null,
      autore && (solo === 'kobo' || fum || R.autori(autore, ordine).length > 1) ? el('small', { textContent: 'di ' + R.firma(autore, ordine) }) : null,
      dati.some(Boolean) ? el('small', { textContent: dati.filter(Boolean).join(' · ') }) : null,
      extra ? el('small', { textContent: extra }) : null,
      f && (extra && solo !== 'kobo' || note.some(x => x.k === 'nome')) ? el('small', { textContent: 'File: ' + f.name }) : null,
      segno || gravi.length ? el('em', { textContent: [segno, ...gravi].filter(Boolean).join(' · ') }) : null,
      no.length && !segno ? el('em', { textContent: 'Manca: ' + no.join(', ') }) : null);
    if (f) t.dataset.id = f.id;
    return t;
  }
  const chiave = v => v.fum ? 'f|' + R.chiaveSerie(v.serie) : v.autore ? R.chiaveAutore(v.autore, v.ordine) : '';
  function perAutore(m) {
    const g = new Map(); for (const v of m) { const k = chiave(v); if (!g.has(k)) g.set(k, []); g.get(k).push(v); }
    return [...g].map(([k, l]) => {
      if (l[0].fum) return el('section', { className: 'autore' }, el('h3', {}, el('b', { textContent: l[0].serie || 'Fumetti senza serie' }), el('small', { textContent: num(l.length, 'fumetto', 'fumetti') })), el('div', {}, ...l.map(v => riga(v))));
      const n = k ? R.autori(l[0].autore, l[0].ordine)[0] : '', c = n && !n.includes(',') ? M.ordina(n).split(', ') : [n], h = el('h3', { className: k ? '' : 'male' });
      /* Il cognome in grassetto è quello usato per l'ordine: se è sbagliato si vede subito. */
      h.append(...(k ? [c[1] ? c[1] + ' ' : '', el('b', { textContent: c[0] })] : [el('b', { textContent: 'Senza autore' })]), el('small', { textContent: num(l.length, 'libro', 'libri') }));
      return el('section', { className: 'autore' }, h, el('div', {}, ...l.map(v => riga(v))));
    });
  }
  /* Le copie dello stesso libro vicine, con quello che serve per scegliere quale tenere. */
  const giorno = d => d ? new Date(d).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  function perCopie(m) {
    const g = new Map(); for (const v of m) { const k = v.f ? R.opera(v.f, v.s) : ''; if (!g.has(k)) g.set(k, []); g.get(k).push(v); }
    return [...g.values()].map(l => el('section', { className: 'autore' },
      el('h3', {}, el('b', { textContent: l[0].titolo }), el('small', { textContent: num(l.length, 'copia', 'copie') })),
      el('div', {}, ...l.map(v => {
        const { f } = v, pari = f.sha256Checksum && l.some(x => x.f !== f && x.f.sha256Checksum === f.sha256Checksum);
        return el('div', { className: 'copia' }, riga({ ...v, note: v.note.filter(x => x.k !== 'doppione') }, [formatoDi(f.name), peso(f.size), f.createdTime && 'aggiunto il ' + giorno(f.createdTime), pari && 'file identico a un’altra copia'].filter(Boolean).join(' · ')),
          el('button', { type: 'button', textContent: inCestino === f.id ? 'Sposto…' : 'Sposta nel cestino', disabled: !!inCestino, onclick: () => cestina(f), aria: { label: `Sposta nel cestino «${f.name}»` } }));
      }))));
  }
  const quanti = k => file.filter(f => statoKobo(f) === k).length, riassunto = () => { const n = quanti('no'), p = quanti('prima'); return [n && `${n} non ancora sul Kobo`, p && `${p} da riscaricare`].filter(Boolean).join(' · ') || 'tutti già sul Kobo'; };
  /* La vista «Sul Kobo»: che cosa manca sul lettore, che cosa è cambiato, che cosa si può togliere dalla cartella. */
  function perKobo(m) {
    const di = k => m.filter(v => v.f && statoKobo(v.f) === k), bt = (t, fai, classe = '') => el('button', { type: 'button', textContent: t, className: classe, disabled: inSegno || !!inCestino, onclick: fai });
    const parte = (k, t, nota, azioni, sotto) => { const l = di(k); return l.length ? [el('section', { className: 'autore' }, el('h3', {}, el('b', { textContent: t }), el('small', { textContent: quantiDi(l) + (nota ? '. ' + nota : '') }), sotto?.(l)), el('div', {}, ...l.map(v => el('div', { className: 'copia' }, riga({ ...v, note: v.note.filter(x => !x.poco) }, k === 'no' ? '' : [letto(v.f), peso(v.f.size)].filter(Boolean).join(' · ')), el('div', { className: 'azioni' }, ...azioni(v.f))))))] : []; };
    return [
      ...parte('no', segnati() ? 'Non ancora sul Kobo' : 'Da segnare', segnati() ? '' : 'Non so ancora se sono sul Kobo.', f => [bt('È sul Kobo', () => segna([{ f, k: f.ver }]))]),
      ...parte('prima', 'Da riscaricare', 'Li hai corretti dopo: sul Kobo c’è la versione di prima.', f => [bt('È aggiornato', () => segna([{ f, k: f.ver }]))]),
      ...parte('si', 'Già sul Kobo', '', f => [bt('Non c’è', () => segna([{ f, k: null }]), 'piano'), bt(inCestino === f.id ? 'Sposto…' : 'Sposta nel cestino', () => cestina(f))], l => l.length > 1 ? bt('Togline più di uno', () => togliInsieme(l)) : null)];
  }
  function strisciaKobo() {
    const s = $('kobo-striscia'), manca = file.filter(f => statoKobo(f) !== 'si').length; s.hidden = solo !== 'kobo' || !file.length; if (s.hidden) return;
    $('ks-testo').textContent = (file.length > 100 ? `Dalla cartella il Kobo prende al massimo 100 file e tu ne hai ${file.length}: togli quelli già letti. ` : '') + (segnati() ? manca ? 'Hai premuto Sincronizza sul Kobo? Aggiorna i segni.' : 'Tutti i file della cartella sono sul Kobo.' : 'Google Drive non dice quali libri hai già sul Kobo. Dimmelo tu dopo aver sincronizzato, oppure lo leggo dal Kobo collegato al computer.');
    $('ks-fatto').hidden = !manca; $('ks-cavo').hidden = !cavo; for (const b of ['ks-fatto', 'ks-cavo']) $(b).disabled = inSegno;
  }
  function voci() {
    const tutto = R.insieme(file, f => schede.get(f.id)), nomi = nomiGiusti();
    const l = O.libri.filter(b => !b.drive).map(b => ({ b, titolo: O.titoloDi(b), autore: b.meta?.author, ordine: b.meta?.sort, note: [], q: 0, fum: b.kind === 'fumetto' }));
    for (const f of file) {
      const s = schede.get(f.id), b = O.libri.find(x => x.drive?.id === f.id), m = b?.mod ? b.meta : null;
      l.push({ f, s, b, fum: R.eFumetto(f), titolo: R.eFumetto(f) ? m ? O.titoloDi(b) : senzaEst(f.name) : (m ? m.title : s?.titolo) || senzaEst(f.name), autore: m ? m.author : s?.autore, ordine: m ? m.sort : s?.ordine, note: R.problemi(f, s, tutto, nomi.get(f.id)), q: b?.mod ? 1 : 2 });
    }
    for (const v of l) if (v.fum) Object.assign(v, { serie: '', num: '' }, (x => ({ serie: x.series, num: x.num }))(R.leggiFumetto(v.titolo)));
    return l;
  }
  const cfr = (a, b) => a.localeCompare(b, 'it', { sensitivity: 'base', numeric: true });
  /* In ordine di autore i fumetti vengono dopo i libri, per serie e numero. */
  const inSerie = (a, b) => !a.serie - !b.serie || cfr(a.serie, b.serie) || (parseFloat(a.num) || 0) - (parseFloat(b.num) || 0) || cfr(a.titolo, b.titolo);
  const cognome = v => v.autore ? M.ordina(R.primo(v.autore, v.ordine)) : '';
  function disegna() {
    const l = voci(), rotti = l.filter(v => v.note.length).length, q = piano(cerca).split(/\s+/).filter(Boolean);
    const conta = new Map(); for (const v of l) for (const k of solo === 'tutti' ? [v.fum ? 'fumetti' : 'libri'] : solo === 'kobo' ? v.f ? [statoKobo(v.f)] : [] : new Set(v.note.map(x => x.k))) conta.set(k, (conta.get(k) || 0) + 1);
    if (tipo && !conta.has(tipo)) tipo = '';
    const m = l.filter(v => (solo === 'tutti' && (!tipo || (tipo === 'fumetti') === v.fum) || solo === 'kobo' && v.f && (!tipo || statoKobo(v.f) === tipo) || solo === 'sistemare' && (tipo ? v.note.some(x => x.k === tipo) : v.note.length)) && q.every(p => piano(`${v.titolo} ${v.autore || ''} ${v.s?.serie || ''} ${v.s?.genere || ''} ${v.f?.name || ''}`).includes(p)));
    m.sort((a, b) => ordine === 'autore' ? a.fum - b.fum || (a.fum ? inSerie(a, b) : 0) || cfr(cognome(a), cognome(b)) || cfr(chiave(a), chiave(b)) || cfr(a.titolo, b.titolo) : a.q - b.q || (ordine === 'titolo' ? cfr(a.titolo, b.titolo) : (b.f?.createdTime || '').localeCompare(a.f?.createdTime || '')));
    const elencare = ordine === 'autore' || solo !== 'tutti'; $('griglia').classList.toggle('lista', elencare);
    $('griglia').replaceChildren(...(solo === 'kobo' ? perKobo(m) : solo === 'sistemare' && tipo === 'doppione' ? perCopie(m) : ordine === 'autore' ? perAutore(m) : m.map(v => elencare ? riga(v) : tessera(v))));
    $('lib-tipi').hidden = conta.size < (solo === 'sistemare' ? 1 : 2);
    $('lib-tipi').replaceChildren(...(solo === 'tutti' ? [['libri', 'Libri'], ['fumetti', 'Fumetti']] : solo === 'kobo' ? [['no', 'Non ancora'], ['prima', 'Da riscaricare'], ['si', 'Già sul Kobo']] : R.TIPI).filter(([k]) => conta.has(k)).map(([k, t]) => el('button', { type: 'button', onclick: () => { tipo = tipo === k ? '' : k; disegna(); }, aria: { pressed: tipo === k } }, t, el('b', { textContent: conta.get(k) }))));
    $('n-sist').textContent = rotti || ''; $('n-sist').hidden = !rotti;
    for (const x of $('lib-solo').children) x.setAttribute('aria-pressed', x.dataset.v === solo);
    const vecchi = file.filter(f => !fresca(f)), dg = vecchi.filter(grande).length, da = vecchi.length - dg;
    $('lib-conta').textContent = errore || [file.length ? quantiDi(l.filter(v => v.f)) + (cartella ? ` in «${cartella.nome}»` : '') : '', da && inLettura ? `leggo i dati, ne mancano ${da}` : dg && inGrandi ? `leggo ancora ${num(dg, 'PDF grande', 'PDF grandi')}` : '', segnati() && solo !== 'kobo' ? riassunto() : '', m.length !== l.length ? `${m.length} mostrati` : ''].filter(Boolean).join(' · ');
    $('lib-conta').classList.toggle('male', !!errore);
    $('lib-barra').hidden = !l.length && !D.collegato();
    strisciaNomi(); strisciaKobo();
    vuota(l, m);
  }
  let tDis; const traPoco = () => { tDis ??= setTimeout(() => { tDis = null; disegna(); }, 250); };
  function vuota(l, m) {
    const v = $('lib-vuota'), di = (t, p, ...b) => { v.replaceChildren(el('h2', { textContent: t }), p ? el('p', { textContent: p }) : '', el('div', { className: 'riga' }, ...b)); v.hidden = false; };
    const bt = (t, f, forte) => el('button', { type: 'button', textContent: t, className: forte ? 'forte' : '', onclick: f });
    v.hidden = true;
    if (!D.collegato()) { di(l.length ? 'Collega la cartella del Kobo' : 'La tua libreria è su Google Drive', 'Collega la cartella «Rakuten Kobo»: qui vedrai tutti i libri, li correggerai e torneranno al loro posto già sistemati.', bt('Collega Google Drive', apriDrive, 1), l.length ? '' : bt('Prova con un libro di esempio', () => O.esempio())); return; }
    if (!cartella) { di('Quale cartella uso?', 'Scegli su Drive la cartella che legge il Kobo.', bt('Scegli la cartella', apriDrive, 1)); return; }
    if (!l.length && ultimo) { di('La cartella è vuota', `In «${cartella.nome}» non ci sono libri né fumetti.`); return; }
    if (l.length && !m.length) di(solo === 'sistemare' && !cerca ? 'È tutto a posto' : 'Nessun libro trovato', solo === 'sistemare' && !cerca ? 'Non manca nessuna informazione.' : 'Prova con un’altra parola.');
  }

  /* ---------- aggiornamento dalla cartella ---------- */
  /* toccato: l'ultima volta che un file è cambiato da qui. Un elenco chiesto prima è già vecchio e si richiede. */
  let inCorso = null, inLettura = false, toccato = 0;
  function aggiorna() {
    if (!D.collegato() || !cartella) return Promise.resolve();
    return inCorso ??= (async () => {
      $('lib-aggiorna').classList.add('gira');
      try {
        const id = cartella.id; let da, l; do { da = Date.now(); l = (await D.elenco(id)).filter(f => !(tolti.get(f.id) >= da)); if (cartella?.id !== id) return; } while (toccato >= da);
        file = l; ultimo = Date.now(); errore = '';
        DB.indice.metti({ id: '#elenco', cartella: id, file });
        for (const k of schede.keys()) if (!l.some(f => f.id === k)) { schede.delete(k); DB.indice.via(k); }
        disegna(); indicizza();
      } catch (e) {
        errore = e.tipo === 'rete' ? (file.length ? 'Senza connessione: vedi la libreria dell’ultima volta.' : 'Senza connessione.') : e.tipo === 'assente' ? 'La cartella non c’è più su Drive: scegline un’altra.' : spiega(e);
        disegna();
      } finally { inCorso = null; $('lib-aggiorna').classList.remove('gira'); }
    })();
  }

  /* Titolo, autore e copertina letti a pezzi: si scaricano poche decine di KB per libro, non il libro intero. */
  async function miniatura(blob) {
    const i = await O.misura(blob), k = Math.min(1, 320 / i.w, 480 / i.h), c = M.tela(i.w * k, i.h * k), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(i.img, 0, 0, c.width, c.height); URL.revokeObjectURL(i.url);
    return M.inBlob(c, 'image/jpeg', .82);
  }
  const scheda = (f, m, cop, mini, { fogli = null, riunire = '' } = {}) => ({ id: f.id, ver: f.ver, v: R.VERSIONE, titolo: m.title || '', autore: m.author || '', ordine: m.sort || '', riunire, pagine: fogli, serie: m.series || '', genere: m.tags || '', editore: m.publisher || '', data: m.date || '', lingua: m.lang || '', trama: R.trama(m.desc), cop, mini, guasto: '' });
  /* La prima pagina di un PDF pesante può richiedere minuti: i dati non la aspettano, la copertina arriva dopo. */
  let inGrandi = false;
  const provati = new Set(), grande = f => ePdf(f) && f.size >= 1.5e6, ePdf = f => /pdf$/i.test(f.mimeType) || /\.pdf$/i.test(f.name);
  async function leggi(f) {
    const s = scheda(f, {}, false, null);
    try {
      if (R.eFumetto(f)) {
        const c = await Fumetti.daLontano(f, (da, a) => D.pezzo(f, da, a)), n = +f.appProperties?.pagine;
        Object.assign(s, scheda(f, c.meta, true, null, { fogli: c.fogli || (n ? { n, stampa: true } : null) }));
        s.mini = await c.leggi(0).then(miniatura).catch(() => null);
      } else if (ePdf(f)) {
        const js = await M.lib('pdfjs'), base = { isEvalSupported: false }; let rotto, tardi = false, guaio = new Promise((_, no) => { rotto = no; });
        /* Se Google tarda già sul primo pezzo tarderà su tutti: in quel caso il PDF intero arriva molto prima. */
        const intero = !grande(f) || f.size < 1.5e8 && await Promise.race([D.pezzo(f, 0, 1023).then(() => false, () => false), new Promise(ok => setTimeout(ok, 4000, true))]);
        if (intero) base.data = new Uint8Array(await (await D.scarica(f)).arrayBuffer());
        else { const t = new js.PDFDataRangeTransport(f.size, null); t.requestDataRange = (a, z) => D.pezzo(f, a, z - 1).then(u => t.onDataRange(a, u.slice()), rotto); Object.assign(base, { range: t, disableAutoFetch: true, disableStream: true, rangeChunkSize: f.size > 2e7 ? 1048576 : 131072 }); }
        const c = js.getDocument(base);
        try {
          const d = await Promise.race([c.promise, guaio]), { info = {}, metadata } = await Promise.race([d.getMetadata(), guaio]);
          Object.assign(s, scheda(f, M.metaPdf(info, metadata), false, null, { fogli: { n: d.numPages, stampa: true } }));
          const foto = Promise.race([M.paginaPdf({ doc: d }, 1, 320, 480), guaio]).then(t => M.inBlob(t, 'image/jpeg', .82)); s.cop = true; provati.add(f.id);
          s.mini = await Promise.race([foto, new Promise(ok => setTimeout(ok, 8000, null))]);
          if (!s.mini) { tardi = true; foto.then(mini => { const o = schede.get(f.id); if (o?.ver === f.ver && !o.mini) { o.mini = mini; DB.indice.metti(o); traPoco(); } }).catch(() => {}).finally(() => c.destroy()); }
        } catch (e) { if (e?.name !== 'PasswordException') throw e; s.guasto = 'Protetto da password'; } finally { guaio.catch(() => {}); if (!tardi) c.destroy(); }
      } else {
        const z = await D.archivio(f), x = await M.scheda(z);
        Object.assign(s, scheda(f, x.meta, !!x.cop.path, null, x));
        if (s.cop) s.mini = await miniatura(new Blob([await z.files[x.cop.path].async('uint8array')], { type: x.cop.type })).catch(() => null);
      }
    } catch (e) {
      if (e instanceof D.Errore) throw e;
      s.guasto = e instanceof M.Problema && /DRM/.test(e.message) ? 'Protetto da DRM' : e instanceof M.Problema && /password/.test(e.message) ? 'Protetto da password' : 'Non si apre'; if (!(e instanceof M.Problema)) console.warn(f.name, e);
    }
    return s;
  }
  let giro = 0;
  async function indicizza() {
    grandi();
    const g = ++giro, coda = file.filter(f => !fresca(f) && !grande(f)).sort((a, b) => b.createdTime.localeCompare(a.createdTime));
    if (!coda.length) { rifoto(); return dopo(); } inLettura = true; disegna();
    await Promise.all([1, 2, 3].map(async () => {
      for (let f; g === giro && (f = coda.shift());) {
        try { const s = await leggi(f); if (g !== giro) return; schede.set(f.id, s); DB.indice.metti(s); traPoco(); }
        catch (e) { if (e.tipo === 'assente') continue; coda.length = 0; if (g === giro && e.tipo !== 'rete') { errore = spiega(e); } return; }
      }
    }));
    if (g === giro) { inLettura = false; disegna(); rifoto(); await dopo(); }
  }
  /* Su certi PDF Google impiega più di dieci secondi a rispondere: si leggono per conto loro, senza fermare gli altri libri. */
  const persi = new Set();
  async function grandi() {
    if (inGrandi) return; inGrandi = true;
    try {
      for (let f; (f = file.find(f => grande(f) && !fresca(f) && !persi.has(f.id + f.ver)));) {
        traPoco();
        try { const s = await leggi(f); if (file.some(x => x.id === f.id && x.ver === f.ver)) { schede.set(f.id, s); DB.indice.metti(s); traPoco(); } else persi.add(f.id + f.ver); }
        catch (e) { if (e.tipo !== 'assente') return; persi.add(f.id + f.ver); }
      }
    } finally { inGrandi = false; disegna(); dopo(); }
  }
  /* Copertine rimaste indietro l'altra volta, per esempio perché l'app è stata chiusa prima che arrivassero. */
  async function rifoto() {
    for (const f of file) { const o = schede.get(f.id); if (!ePdf(f) || provati.has(f.id) || !fresca(f) || !o.cop || o.mini) continue; provati.add(f.id); try { const s = await leggi(f); if (s.mini && schede.get(f.id) === o) { o.mini = s.mini; DB.indice.metti(o); traPoco(); } } catch { return; } }
  }

  /* ---------- apertura ---------- */
  const dati = f => ({ id: f.id, nome: f.name, ver: f.ver || D.versione(f), url: f.webViewLink || '', mio: f.appProperties?.nome === 'mio', bloccato: f.capabilities?.canEdit === false });
  let aperto = null;
  /* Se stai guardando «Genere» il libro si apre già sul campo Generi. */
  const CAMPO = { titolo: 'title', autore: 'author', genere: 'tags', editore: 'publisher', data: 'date', lingua: 'lang', trama: 'desc' };
  async function apriVoce(f, b, t) {
    if (b) await O.scegli(b); else await apri(f, t);
    if (solo !== 'sistemare' || !tipo || !O.inBanco()) return;
    if (tipo === 'copertina') O.mostra('copertina'); else if (CAMPO[tipo]) { O.mostra('dettagli'); $('m-' + CAMPO[tipo]).focus(); }
  }
  async function apri(f, t) {
    if (aperto) return; aperto = f.id;
    const v = el('span', { className: 'avanza' }, el('span')); t?.classList.add('apre'); t?.querySelector('.cop').append(v);
    try {
      const blob = await D.scarica(f, p => { v.firstChild.style.transform = `scaleX(${p})`; }), b = O.nuovo(blob, f.name); b.drive = dati(f);
      await O.pronto(b); await O.copertina(b); O.libri.push(b); O.salva(b, 1); await O.scegli(b);
    } catch (e) {
      if (e instanceof M.Problema) await chiedi('Questo libro non si può aprire', e.message, [['Ho capito', 'ok', 1]]); else avviso(spiega(e));
      if (e.tipo === 'assente') aggiorna();
    } finally { aperto = null; v.remove(); t?.classList.remove('apre'); }
  }
  /* Tornando in libreria restano sul banco solo i libri con qualcosa da salvare. */
  function riordina() { for (const b of [...O.libri]) if (b.drive && !b.mod && !b.inInvio) O.togli(b); }

  /* ---------- salvataggio su Drive ---------- */
  const di = t => { $('esito').textContent = t; };
  async function salva(b) {
    if (b.inInvio) return false;
    di('Preparo il file…'); b.inInvio = true;
    try {
      const f = await O.prodotto(b, p => di(`Preparo le pagine… ${Math.round(p * 100)}%`)), nome = O.nomeFile(b), scelto = O.nomeMio(b), mio = scelto === !!b.drive?.mio ? undefined : scelto; let id = b.drive?.id, ora = null;
      if (id) {
        di('Controllo il libro su Drive…');
        try { ora = await D.file(id); if (ora.trashed) ora = null; } catch (e) { if (e.tipo !== 'assente') throw e; }
        if (!ora) { if (await chiedi('Il libro non è più su Drive', `«${b.drive.nome}» è stato eliminato o spostato nel cestino. Vuoi aggiungere la versione corretta come libro nuovo?`, [['Annulla', ''], ['Aggiungi', 'si', 1]]) !== 'si') return false; id = null; }
        else if (D.versione(ora) !== b.drive.ver && await chiedi('Il libro è cambiato su Drive', 'Dopo che l’hai aperto qui, qualcuno (forse tu, da un altro dispositivo) lo ha modificato. Se salvi, vale la versione che hai davanti ora.', [['Annulla', ''], ['Salva questa', 'si', 1]]) !== 'si') return false;
      } else {
        await aggiorna(); const g = file.find(x => x.name === nome);
        if (g) { const r = await chiedi('C’è già un libro con questo nome', `In «${cartella.nome}» esiste già «${nome}».`, [['Annulla', ''], ['Tieni entrambi', 'due'], ['Sostituisci', 'si', 1]]); if (!r) return false; if (r === 'si') { id = g.id; ora = g; } }
      }
      if (ora && ora.sha256Checksum === await D.sha(f)) {
        if (ora.name === nome && mio === undefined) { b.mod = false; b.drive = dati(ora); O.salva(b, 1); avviso('Non c’è nulla da salvare: su Drive il libro è già così.'); return false; }
        const f2 = await D.rinomina(id, nome, mio); b.mod = false; return fatto(b, f2);
      }
      if (ora && !mem.get('avvisato')) {
        if (await chiedi('Sostituisco il libro su Drive', 'Il file prende il posto di quello che c’è adesso. Google conserva di solito la versione di prima per 30 giorni: la ritrovi in Controllo, «Versioni precedenti».', [['Annulla', ''], ['Sostituisci', 'si', 1]]) !== 'si') return false;
        mem.set('avvisato', 1);
      }
      /* Le modifiche fatte durante l'invio rimettono il segno da sole. */
      b.mod = false;
      try { return await fatto(b, await D.invia(f, { id, nome, cartella: cartella.id, mio, pagine: b.kind === 'fumetto' && b.core.pagine }, p => di(`Invio ${peso(f.size)} a Drive… ${Math.round(p * 100)}%`))); }
      catch (e) { b.mod = true; throw e; }
    } finally { b.inInvio = false; di(''); if (!O.inBanco()) { riordina(); disegna(); } }
  }
  async function fatto(b, f) {
    b.drive = dati(f); b.salvato = true; b.esempio = false; b.fname = null; O.salva(b, 1);
    const m = O.finale(b), c = b.vista || b.orig, s = scheda(f, m, !!c, c ? await miniatura(c.blob).catch(() => b.mini) : null, { fogli: b.core.fogli });
    schede.set(f.id, s); DB.indice.metti(s);
    const i = file.findIndex(x => x.id === f.id); if (i < 0) file.push(f); else file[i] = f;
    DB.indice.metti({ id: '#elenco', cartella: cartella.id, file });
    O.scaffale(); if (b === O.cur) O.barra(); dopo(); return true;
  }
  async function avvia(lista) {
    if (!D.collegato() || !cartella) return apriDrive();
    await O.occupato('Preparo il file…', async () => {
      let n = 0; for (const b of lista) { try { if (await salva(b)) n++; } catch (e) { avviso(spiega(e)); return; } }
      if (n) avviso(n > 1 ? `${n} libri salvati su Drive. Sul Kobo premi Sincronizza.` : 'Salvato su Drive. Sul Kobo premi Sincronizza.');
    });
  }

  /* ---------- cestino di Drive ---------- */
  /* tolti: quando è stato cestinato ogni file, perché un elenco chiesto prima non lo faccia ricomparire. */
  let inCestino = null; const tolti = new Map();
  const ricorda = () => DB.indice.metti({ id: '#elenco', cartella: cartella.id, file });
  function togli(f) { const s = schede.get(f.id); tolti.set(f.id, Date.now()); file = file.filter(x => x.id !== f.id); schede.delete(f.id); DB.indice.via(f.id); return s; }
  async function cestina(f, sempre) {
    if (inCestino) return; const b = O.libri.find(x => x.drive?.id === f.id);
    if (b?.inInvio) return avviso('Sto ancora salvando questo libro: riprova tra poco.');
    if (f.capabilities?.canTrash === false) return avviso('Google non permette di spostare questo file nel cestino: puoi farlo solo da Drive.');
    inCestino = f.id;
    try {
      if ((sempre || b?.mod || !mem.get('cestino')) && await chiedi('Sposto il libro nel cestino?', `«${f.name}» sparisce dalla cartella che legge il Kobo.${b?.mod ? ' Le modifiche non salvate si perdono.' : ''} Nel cestino di Google Drive resta 30 giorni.${statoKobo(f) === 'si' ? ' Kobo non spiega se la copia già scaricata resta sul lettore: dopo la prima volta sincronizza e controlla.' : ''}`, [['Annulla', ''], ['Sposta nel cestino', 'si', 1]]) !== 'si') return;
      disegna(); await D.cestina(f.id); mem.set('cestino', 1); const s = togli(f); ricorda();
      if (b) { O.togli(b); if (O.inBanco()) O.vai('libreria'); }
      avviso(`«${f.name}» è nel cestino di Drive.`, 'Annulla', () => ripesca(f, s, b), true);
    } catch (e) { avviso(e.tipo === 'assente' ? 'Questo file su Drive non c’è già più.' : spiega(e)); if (e.tipo === 'assente') aggiorna(); }
    finally { inCestino = null; disegna(); }
  }
  async function ripesca(f, s, b) {
    try {
      const g = await D.cestina(f.id, false); tolti.delete(f.id); if (!file.some(x => x.id === g.id)) file.push(g);
      if (s) { schede.set(s.id, s); DB.indice.metti(s); } ricorda();
      if (b?.mod && !O.libri.includes(b)) { O.libri.push(b); O.salva(b, 1); }
      disegna(); avviso(`«${g.name}» è di nuovo nella libreria.`);
    } catch (e) { avviso(spiega(e), 'Riprova', () => ripesca(f, s, b), true); }
  }
  /* Più libri insieme: si scelgono da un elenco e si possono rimettere tutti con «Annulla». */
  async function togliInsieme(l) {
    const liberi = l.filter(v => !v.b?.mod && !v.b?.inInvio && v.f.capabilities?.canTrash !== false), finiti = liberi.some(v => v.f.appProperties?.letto === '100');
    const scelti = await scegliLibri({ titolo: 'Togli dalla cartella', testo: finiti ? 'Ho già scelto quelli che hai finito.' : 'Scegli i libri da spostare nel cestino di Google Drive.', nota: 'Restano nel cestino 30 giorni. Kobo non spiega se il libro già scaricato resta anche sul lettore: la prima volta provane uno solo, sincronizza e controlla.', l: liberi.map(v => ({ v, si: v.f.appProperties?.letto === '100', t: v.titolo, s: [R.firma(v.autore, v.ordine), letto(v.f), peso(v.f.size)].filter(Boolean).join(' · ') })), bottone: n => n ? `Sposta ${num(n, 'libro', 'libri')} nel cestino` : 'Scegli almeno un libro' });
    if (!scelti?.length || inCestino) return; inCestino = 'più'; disegna(); const via = [];
    try {
      const r = await tuttiInsieme(scelti, async ({ v: { f } }) => { await D.cestina(f.id); via.push({ f, s: togli(f) }); });
      if (via.length) avviso(`${num(via.length, 'libro spostato', 'libri spostati')} nel cestino di Drive.${r.guaio ? ' ' + spiega(r.guaio) : r.no ? ` ${r.no} non si possono spostare.` : ''}`, 'Annulla', () => ripescaInsieme(via), true); else avviso(r.guaio ? spiega(r.guaio) : 'Google non permette di spostare questi file.');
    } finally { inCestino = null; disegna(); }
  }
  async function ripescaInsieme(l) {
    const r = await tuttiInsieme(l, async x => { const g = await D.cestina(x.f.id, false); tolti.delete(g.id); if (!file.some(y => y.id === g.id)) file.push(g); if (x.s) { schede.set(x.s.id, x.s); DB.indice.metti(x.s); } x.ok = true; });
    disegna(); const no = l.filter(x => !x.ok); if (no.length) avviso(r.guaio ? spiega(r.guaio) : `${num(no.length, 'libro non è tornato', 'libri non sono tornati')} nella cartella.`, 'Riprova', () => ripescaInsieme(no), true); else avviso(`${num(l.length, 'libro', 'libri')} di nuovo nella libreria.`);
  }
  $('b-cestino').onclick = () => { const id = O.cur.drive.id, f = file.find(x => x.id === id); if (f) cestina(f, true); else avviso('Questo file non è più nella cartella.'); };

  /* ---------- segni del Kobo ---------- */
  let inSegno = false;
  /* Un elenco di libri con le caselle: restituisce quelli scelti, o niente se si annulla. */
  function scegliLibri({ titolo, testo, nota, l, bottone }) {
    return new Promise(ok => {
      const d = $('d-scelta'), tutti = $('ds-tutti'); $('ds-t').textContent = titolo; $('ds-testo').textContent = testo; $('ds-nota').textContent = nota || '';
      $('ds-lista').replaceChildren(...l.map(x => { x.c = el('input', { type: 'checkbox', checked: x.si }); x.c.onchange = conta; return el('li', {}, el('label', {}, x.c, el('b', { textContent: x.t }), x.s ? el('small', { textContent: x.s }) : null)); }));
      function conta() { const n = l.filter(x => x.c.checked).length; $('ds-si').textContent = bottone(n); $('ds-si').disabled = !n; tutti.textContent = n === l.length ? 'Togli tutte le spunte' : 'Seleziona tutti'; tutti.hidden = l.length < 3; }
      tutti.onclick = () => { const v = l.some(x => !x.c.checked); l.forEach(x => { x.c.checked = v; }); conta(); };
      let r = null; $('ds-si').onclick = () => { r = l.filter(x => x.c.checked); d.close(); }; $('ds-chiudi').onclick = () => d.close(); d.onclose = () => ok(r); conta(); d.showModal(); $('ds-lista').scrollTop = 0;
    });
  }
  /* l: { f, k: versione sul Kobo o niente, letto }. */
  async function segna(l, muto) {
    if (inSegno) return; inSegno = true; disegna();
    try {
      const prima = l.map(({ f }) => ({ f, k: f.appProperties?.kobo || null, letto: f.appProperties?.letto ?? null }));
      const r = await tuttiInsieme(l, async x => segnaNome(await D.segnaKobo(x.f.id, x.k, x.letto)));
      if (r.guaio) { avviso(spiega(r.guaio)); return r; }
      if (r.no) avviso(`Google non permette di segnare ${num(r.no, 'libro', 'libri')}.`);
      else if (!muto) avviso(l.length > 1 ? `${num(l.length, 'libro segnato', 'libri segnati')} come già sul Kobo.` : l[0].k ? 'Segnato: è sul Kobo.' : 'Segnato: non è sul Kobo.', 'Annulla', () => segna(prima, true));
      return r;
    } finally { inSegno = false; disegna(); if (O.inBanco()) O.barra(); }
  }
  $('ks-fatto').onclick = async () => {
    const l = voci().filter(v => v.f && statoKobo(v.f) !== 'si').sort((a, b) => cfr(a.titolo, b.titolo));
    const r = await scegliLibri({ titolo: 'Che cosa c’è sul Kobo?', testo: 'Dopo la sincronizzazione i libri della cartella dovrebbero essere tutti sul Kobo. Togli la spunta a quelli che lì non vedi.', l: l.map(v => ({ v, si: true, t: v.titolo, s: [R.firma(v.autore, v.ordine), statoKobo(v.f) === 'prima' && 'corretto dopo l’ultima volta'].filter(Boolean).join(' · ') })), bottone: n => n ? `Segna ${num(n, 'libro', 'libri')} come sul Kobo` : 'Scegli almeno un libro' });
    if (r?.length) segna(r.map(x => ({ f: x.v.f, k: x.v.f.ver })));
  };
  O.suBarra = b => { const f = b.drive && file.find(x => x.id === b.drive.id), k = statoKobo(f); $('b-kobo').hidden = !f; $('b-kobo').disabled = inSegno; $('b-kobo').textContent = k === 'si' ? 'Segna: non è sul Kobo' : 'Segna: è già sul Kobo'; };
  $('b-kobo').onclick = () => { const f = file.find(x => x.id === O.cur.drive.id); if (f) segna([{ f, k: statoKobo(f) === 'si' ? null : f.ver }]); };

  /* ---------- il Kobo collegato col cavo ---------- */
  /* Sul telefono il Kobo non si può leggere. Dove il browser non sa aprire una cartella si sceglie il file a mano. */
  const cavo = !!self.showDirectoryPicker || !matchMedia('(pointer:coarse)').matches;
  const byte = async h => new Uint8Array(await (await h.getFile()).arrayBuffer());
  async function dentro(dir, l) { let h = dir; for (const [i, n] of l.entries()) h = i < l.length - 1 ? await h.getDirectoryHandle(n) : await h.getFileHandle(n); return h; }
  async function daCartella() {
    let dir; try { dir = await showDirectoryPicker({ id: 'kobo', mode: 'read' }); } catch (e) { if (e.name === 'AbortError') return null; throw e; }
    for (const [su, base] of [[['.kobo'], dir], [[], null]]) {
      let h; try { h = await dentro(dir, [...su, 'KoboReader.sqlite']); } catch (e) { if (e.name === 'NotFoundError' || e.name === 'TypeMismatchError') continue; throw e; }
      const wal = await dentro(dir, [...su, 'KoboReader.sqlite-wal']).then(byte).catch(() => null), l = Kobo.leggi(await byte(h), wal), r = [];
      /* Se il registro dice dove sta il file, si guarda il file: potrebbe essere stato cancellato, e la sua dimensione è quella vera. */
      for (const x of l) { const p = base && Kobo.percorso(x.id); if (p) try { x.dim = (await (await dentro(base, p)).getFile()).size; } catch (e) { if (e.name === 'NotFoundError') continue; } r.push(x); }
      return r;
    }
    throw new Kobo.Illeggibile('In questa cartella non c’è il registro del Kobo. Scegli il disco «KOBOeReader», non una sua sottocartella.');
  }
  const daFile = () => new Promise((ok, no) => { const i = $('f-kobo'); i.value = ''; i.oncancel = () => ok(null); i.onchange = () => i.files[0].arrayBuffer().then(b => ok(Kobo.leggi(new Uint8Array(b))), no).catch(no); i.click(); });
  $('ks-cavo').onclick = async () => {
    const cartelle = !!self.showDirectoryPicker;
    if (await chiedi('Leggi dal Kobo', 'Collega il Kobo al computer col cavo e sul suo schermo tocca «Connetti». ' + (cartelle ? 'Poi scegli il disco «KOBOeReader»: leggo quali libri ci sono e a che punto sei. Sul Kobo non cambia niente.' : 'Poi scegli il file «KoboReader.sqlite» nella cartella nascosta «.kobo». Sul Kobo non cambia niente.'), [['Annulla', ''], [cartelle ? 'Scegli il Kobo' : 'Scegli il file', 'si', 1]]) !== 'si') return;
    try {
      const libri = await (cartelle ? daCartella() : daFile()); if (!libri) return;
      const { trovati, altri } = Kobo.abbina(file, libri, { scheda: f => schede.get(f.id), nomiPrima: f => storia.filter(v => v.id === f.id).flatMap(v => [v.da, v.a]) });
      if (!trovati.size) return avviso(libri.length ? `Sul Kobo ci sono ${num(libri.length, 'libro', 'libri')}, ma nessuno di questa cartella. I segni restano come prima.` : 'Sul Kobo non trovo nessun libro. I segni restano come prima.', 'Ho capito', () => {}, true);
      const l = file.map(f => { const t = trovati.get(f.id); return { f, k: t ? t.uguale ? f.ver : 'prima' : null, letto: t ? t.letto : null }; }).filter(({ f, k, letto }) => (f.appProperties?.kobo || null) !== k || (f.appProperties?.letto ?? null) !== (letto == null ? null : String(letto)));
      const r = l.length ? await segna(l, true) : null; if (r?.guaio || r?.no) return;
      const finiti = file.filter(f => statoKobo(f) === 'si' && f.appProperties.letto === '100').length;
      avviso([`Letto il Kobo: ${num(quanti('si'), 'libro della cartella è già lì', 'libri della cartella sono già lì')}${finiti ? `, ${num(finiti, 'finito', 'finiti')}` : ''}`, quanti('prima') && `${num(quanti('prima'), 'è da riscaricare', 'sono da riscaricare')}`, quanti('no') && `${num(quanti('no'), 'non c’è ancora', 'non ci sono ancora')}`].filter(Boolean).join(', ') + '.' + (altri ? ` ${altri > 1 ? `Altri ${altri} libri sono` : 'Un altro libro è'} solo sul Kobo.` : ''), 'Ho capito', () => {}, true);
    } catch (e) { avviso(e instanceof Kobo.Illeggibile ? e.message : e.name === 'NotReadableError' || e.name === 'NotFoundError' ? 'Il Kobo si è scollegato durante la lettura. Ricollegalo e riprova.' : spiega(e), 'Ho capito', () => {}, true); }
  };

  /* ---------- nomi dei file: «Titolo - Autore» ---------- */
  /* mem «nomi»: 'auto' = li tengo in ordine da solo, 'no' = spento, niente = non ancora chiesto. */
  let inNomi = false, storia = [], saltati = new Set();
  const automatici = () => mem.get('nomi') === 'auto';
  const daRinominare = () => { const n = nomiGiusti(); return file.filter(f => n.has(f.id) && n.get(f.id) !== f.name && !saltati.has(f.id)).map(f => ({ f, nome: n.get(f.id) })); };
  /* Il nome che avrà il libro aperto con i dati scritti in questo momento. */
  O.nomeAuto = b => {
    if (!automatici() || b.drive.mio || !b.meta || b.kind === 'fumetto') return null; const m = O.finale(b), i = file.find(f => f.id === b.drive.id); if (!i) return null;
    return R.nomi(file, f => f === i ? { titolo: m.title, autore: m.author, ordine: m.sort } : fresca(f) ? schede.get(f.id) : null).get(i.id) || null;
  };
  function segnaNome(f) {
    toccato = Date.now();
    const i = file.findIndex(x => x.id === f.id); if (i >= 0) file[i] = f;
    const b = O.libri.find(x => x.drive?.id === f.id); if (b) { Object.assign(b.drive, { nome: f.name, mio: f.appProperties?.nome === 'mio' }); O.salva(b, 1); if (b === O.cur) O.barra(); }
  }
  async function tuttiInsieme(l, fai, passo) {
    const coda = [...l]; let n = 0, no = 0, guaio = null;
    await Promise.all([1, 2, 3].map(async () => {
      for (let x; !guaio && (x = coda.shift());) try { await fai(x); n++; passo?.(n); }
      catch (e) { if (e.tipo === 'assente' || e.tipo === 'permesso' || e.tipo === 'altro') { saltati.add(x.f?.id || x.id); no++; console.warn(e); } else guaio = e; }
    }));
    if (cartella) DB.indice.metti({ id: '#elenco', cartella: cartella.id, file });
    return { n, no, guaio };
  }
  async function rinomina(l, passo) {
    inNomi = true;
    try {
      const r = await tuttiInsieme(l.filter(x => !O.libri.some(b => b.drive?.id === x.f.id && b.inInvio)), async ({ f, nome }) => {
        const g = await D.rinomina(f.id, nome), v = storia.find(x => x.id === f.id);
        if (v) v.a = nome; else storia.push({ id: f.id, da: f.name, a: nome }); segnaNome(g);
      }, passo);
      DB.indice.metti({ id: '#nomi', voci: storia }); return r;
    } finally { inNomi = false; }
  }
  async function dopo() {
    if (!automatici() || inNomi || inLettura || !cartella) return;
    const l = daRinominare(); if (!l.length) return;
    const { n, guaio } = await rinomina(l); disegna();
    if (n) avviso(n === 1 ? `File rinominato: «${l[0].nome}».` : `${n} file rinominati.`, 'Vedi', apriNomi); else if (guaio && guaio.tipo !== 'rete') avviso(spiega(guaio));
  }
  function strisciaNomi() {
    const n = D.collegato() && !inLettura && solo !== 'kobo' && mem.get('nomi') == null ? daRinominare().length : 0;
    $('nomi-striscia').hidden = !n; if (n && daRinominare().some(x => R.eFumetto(x.f))) $('ns-testo').textContent = n === 1 ? 'Un file ha un nome da sistemare.' : `${n} file hanno un nome da sistemare.`; else if (n) $('ns-testo').textContent = n === 1 ? 'Un file non si chiama «Titolo - Autore».' : `${n} file non si chiamano «Titolo - Autore».`;
  }
  function apriNomi() {
    const l = daRinominare(), auto = automatici(), fuori = file.filter(f => fresca(f) && !R.eFumetto(f) && f.appProperties?.nome !== 'mio' && !nomiGiusti().has(f.id)).length, q = $('dn-lista');
    q.replaceChildren(...l.map(x => { x.c = el('input', { type: 'checkbox', checked: true }); x.c.onchange = conta; return el('li', {}, el('label', {}, x.c, el('small', { textContent: x.f.name }), el('b', { textContent: x.nome }))); }));
    $('dn-stato').textContent = l.length ? (l.length === 1 ? 'Ecco come cambia il file:' : `Ecco come cambiano ${l.length} file:`) : auto ? 'I file si chiamano già tutti «Titolo - Autore», e ci penso io quando ne aggiungi o ne correggi uno.' : 'I file si chiamano già tutti «Titolo - Autore».';
    $('dn-nota').textContent = [l.length ? 'Da qui in poi lo faccio da solo, per ogni libro nuovo o corretto. Togli la spunta ai libri che vuoi lasciare come sono: per esempio quello che stai leggendo, perché il Kobo potrebbe mostrarlo come nuovo e perdere il segno.' : '', fuori ? (fuori > 1 ? `Altri ${fuori} file restano come sono` : 'Un altro file resta com’è') + ': prima vanno sistemati titolo o autore.' : ''].filter(Boolean).join(' ');
    $('dn-si').hidden = !l.length && auto; $('dn-spegni').hidden = !auto; $('dn-indietro').hidden = !storia.some(v => file.some(f => f.id === v.id && f.name === v.a));
    function conta() { const n = l.filter(x => x.c.checked).length; $('dn-si').textContent = n ? `Rinomina ${n} file` : 'Tieni i nomi in ordine'; }
    conta();
    $('dn-si').onclick = () => lavoraNomi(async () => {
      const si = l.filter(x => x.c.checked), no = l.filter(x => !x.c.checked);
      if (no.length) { const r = await tuttiInsieme(no, async x => segnaNome(await D.rinomina(x.f.id, null, true))); if (r.guaio) throw r.guaio; }
      const r = await rinomina(si, n => { $('dn-stato').textContent = `Rinomino… ${n} di ${si.length}`; });
      if (r.guaio) throw r.guaio; mem.set('nomi', 'auto'); $('d-nomi').close(); avviso(r.n ? `${num(r.n, 'file rinominato', 'file rinominati')}${r.no ? `, ${r.no} non modificabili` : ''}. Sul Kobo premi Sincronizza.` : 'I nomi dei file restano in ordine da soli.');
    });
    if (!$('d-nomi').open) $('d-nomi').showModal();
  }
  async function lavoraNomi(fai) {
    const b = [...$('d-nomi').querySelectorAll('button,input')]; b.forEach(x => x.disabled = true);
    try { await fai(); } catch (e) { apriNomi(); $('dn-stato').textContent = spiega(e); } finally { b.forEach(x => x.disabled = false); disegna(); }
  }
  $('dn-indietro').onclick = () => lavoraNomi(async () => {
    mem.set('nomi', 'no'); const l = storia.filter(v => file.some(f => f.id === v.id && f.name === v.a));
    const r = await tuttiInsieme(l, async v => { segnaNome(await D.rinomina(v.id, v.da)); storia = storia.filter(x => x !== v); }, n => { $('dn-stato').textContent = `Rimetto i nomi… ${n} di ${l.length}`; });
    DB.indice.metti({ id: '#nomi', voci: storia }); if (r.guaio) throw r.guaio; $('d-nomi').close(); avviso('I file hanno di nuovo il nome di prima. I nomi automatici sono spenti.');
  });
  $('dn-spegni').onclick = () => { mem.set('nomi', 'no'); $('d-nomi').close(); avviso('Nomi automatici spenti: li riaccendi da «Google Drive», «Nomi dei file».'); };
  $('dn-chiudi').onclick = () => $('d-nomi').close(); $('ns-si').onclick = apriNomi; $('dd-nomi').onclick = () => { $('d-drive').close(); apriNomi(); };
  $('ns-no').onclick = () => { mem.set('nomi', 'no'); disegna(); avviso('Va bene. Quando vuoi, li trovi in «Google Drive», «Nomi dei file».'); };

  $('b-invia').onclick = () => avvia([O.cur]);
  $('b-tutti').onclick = () => avvia(O.libri.filter(b => O.daSalvare(b) && !b.esempio));

  /* ---------- versioni precedenti ---------- */
  $('b-versioni').onclick = async () => {
    const b = O.cur, q = $('dv-lista'); $('dv-stato').textContent = 'Le cerco su Drive…'; q.replaceChildren(); $('d-versioni').showModal();
    try {
      const l = await D.versioni(b.drive.id); $('dv-stato').textContent = l.length > 1 ? 'Ripristinandone una, quella attuale resta in questo elenco.' : 'Su Drive c’è solo la versione attuale.';
      q.replaceChildren(...l.map((r, i) => el('li', {}, el('span', { textContent: new Date(r.modifiedTime).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' }) }), el('small', { textContent: peso(+r.size || 0) + (i ? '' : ' · attuale') }), i ? el('button', { type: 'button', textContent: 'Ripristina', onclick: () => ripristina(b, r) }) : '')));
    } catch (e) { $('dv-stato').textContent = spiega(e); }
  };
  async function ripristina(b, r) {
    const bt = $('d-versioni').querySelectorAll('button'); bt.forEach(x => x.disabled = true); $('dv-stato').textContent = 'Ripristino…';
    try {
      const f = await D.invia(await D.versioneVecchia(b.drive.id, r.id), { id: b.drive.id, nome: b.drive.nome });
      $('d-versioni').close(); O.togli(b); const i = file.findIndex(x => x.id === f.id); if (i >= 0) file[i] = f; schede.delete(f.id);
      avviso('Versione ripristinata.'); O.vai('libreria'); indicizza();
    } catch (e) { $('dv-stato').textContent = spiega(e); bt.forEach(x => x.disabled = false); }
  }
  $('dv-chiudi').onclick = () => $('d-versioni').close();

  /* ---------- finestra di Google Drive ---------- */
  function statoDrive() {
    const si = D.collegato() && cartella; $('b-drive').classList.toggle('si', !!si);
    $('drive-stato').textContent = si ? cartella.nome : D.collegato() ? 'Scegli la cartella' : 'Collega Drive';
  }
  const dico = (t, male) => { const s = $('dd-stato'); s.textContent = t || ''; s.hidden = !t; s.classList.toggle('male', !!male); if (t) s.scrollIntoView({ block: 'nearest' }); };
  function quadro() {
    const c = D.collegato(); $('dd-entra').hidden = c; $('dd-dentro').hidden = $('dd-scollega').hidden = !c; $('dd-incolla').hidden = !navigator.clipboard?.readText;
    if (c) {
      $('dd-chi').textContent = D.chi() ? `Collegato come ${D.chi()}.` : 'Collegato.';
      $('dd-cart').replaceChildren(cartella ? 'La libreria è la cartella ' : 'Nessuna cartella scelta.', cartella ? el('a', { href: 'https://drive.google.com/drive/folders/' + encodeURIComponent(cartella.id), target: '_blank', rel: 'noopener', textContent: cartella.nome }) : '');
      $('dd-cambia').open = !cartella;
    }
  }
  function apriDrive() { dico(''); $('dd-lista').replaceChildren(); $('dd-qr').hidden = true; quadro(); if (!$('d-drive').open) $('d-drive').showModal(); }
  $('b-drive').onclick = apriDrive; $('dd-chiudi').onclick = () => $('d-drive').close();
  const lavora = async (t, f) => { const b = [...$('d-drive').querySelectorAll('button')]; b.forEach(x => x.disabled = true); dico(t); try { return await f(); } catch (e) { dico(spiega(e), 1); } finally { b.forEach(x => x.disabled = false); } };

  function usa(c) {
    if (cartella?.id !== c.id) { file = []; schede = new Map(); ultimo = 0; giro++; inLettura = false; }
    cartella = c; mem.set('cartella', c); errore = ''; statoDrive(); quadro(); disegna(); return aggiorna();
  }
  /* La cartella del Kobo si trova da sola; se ce n'è più di una si sceglie. */
  async function trova() {
    const l = await D.cartelle('Rakuten Kobo');
    if (l.length === 1) { usa({ id: l[0].id, nome: l[0].name }); return true; }
    if (l.length) { apriDrive(); dico('Ci sono più cartelle «Rakuten Kobo»: quale legge il tuo Kobo?'); $('dd-lista').replaceChildren(...l.map(f => el('button', { type: 'button', onclick: () => { usa({ id: f.id, nome: f.name }); $('d-drive').close(); } }, el('span', { textContent: f.name }), el('i', { textContent: 'creata il ' + new Date(f.createdTime).toLocaleDateString('it-IT') })))); }
    else { apriDrive(); dico('Su questo Drive non trovo la cartella «Rakuten Kobo». Collega prima il Kobo a Google Drive, oppure incolla il link di un’altra cartella.', 1); }
    return false;
  }
  async function entra(p) {
    await D.collega(p); dico('Collegato. Cerco la cartella del Kobo…'); statoDrive(); quadro();
    if (cartella || await trova()) { if (cartella) aggiorna(); $('d-drive').close(); avviso('Google Drive collegato.'); }
    navigator.storage?.persist?.();
  }
  $('dd-codice').onsubmit = e => { e.preventDefault(); const c = D.leggiCodice($('dd-cod').value); if (!c) return dico('Questo codice non è completo. Copialo di nuovo dall’altro dispositivo.', 1); lavora('Collego…', async () => { await entra(c); $('dd-cod').value = ''; }); };
  $('dd-incolla').onclick = async () => { try { $('dd-cod').value = (await navigator.clipboard.readText()).trim(); $('dd-codice').requestSubmit(); } catch { dico('Non posso leggere gli appunti: incolla il codice nel campo qui sotto.', 1); $('dd-cod').focus(); } };
  async function copia(t, b) { try { await (typeof t === 'string' ? navigator.clipboard.writeText(t) : navigator.clipboard.write([new ClipboardItem({ 'text/plain': t.then(x => new Blob([x], { type: 'text/plain' })) })])); const p = b.textContent; b.textContent = 'Copiato'; setTimeout(() => { b.textContent = p; }, 1800); } catch { dico('Non riesco a copiare: riprova.', 1); } }
  $('dd-copia').onclick = e => copia(D.script(), e.target);
  $('dd-ponte').onsubmit = e => { e.preventDefault(); const u = D.indirizzoValido($('dd-url').value); if (!u) return dico('Serve l’URL dell’app web: comincia con https://script.google.com/ e finisce con /exec.', 1); lavora('Provo il collegamento…', async () => { await entra({ u, k: D.chiaveNuova() }); $('dd-url').value = ''; }); };
  $('dd-altra').onsubmit = e => {
    e.preventDefault(); const t = $('dd-link').value.trim(), id = (t.match(/folders\/([\w-]{10,})/) || t.match(/^([\w-]{20,})$/) || [])[1];
    if (!id) return dico('Incolla il link della cartella, come compare aprendola su Google Drive.', 1);
    lavora('Apro la cartella…', async () => { const f = await D.file(id); if (f.mimeType !== D.CARTELLA) return dico('Questo link non porta a una cartella.', 1); $('dd-link').value = ''; await usa({ id: f.id, nome: f.name }); $('d-drive').close(); });
  };
  $('dd-cerca').onclick = () => lavora('Cerco la cartella…', async () => { if (await trova()) $('d-drive').close(); });
  const indirizzoApp = () => location.origin + location.pathname.replace(/index\.html$/, '') + '#collega=' + D.codice();
  $('dd-mostra').onclick = () => lavora('', async () => {
    const q = (await M.lib('qr'))(0, 'M'); q.addData(indirizzoApp()); q.make();
    const n = q.getModuleCount(), c = $('dd-tela'), g = c.getContext('2d'), k = 6; c.width = c.height = (n + 8) * k; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.width); g.fillStyle = '#000';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + 4) * k, (y + 4) * k, k, k);
    $('dd-qr').hidden = false; $('dd-qr').scrollIntoView({ block: 'nearest' });
  });
  $('dd-cod-copia').onclick = e => copia(D.codice(), e.target);
  $('dd-scollega').onclick = async () => {
    $('d-drive').close();
    if (await chiedi('Scollegare questo dispositivo?', 'Qui non vedrai più la libreria. I libri su Drive restano dove sono.', [['Annulla', ''], ['Scollega', 'si', 1]]) !== 'si') return;
    D.scollega(); cartella = null; mem.set('cartella', null); file = []; giro++; inLettura = false; for (const k of schede.keys()) DB.indice.via(k); schede = new Map(); DB.indice.via('#elenco'); DB.indice.via('#nomi'); storia = []; statoDrive(); disegna();
  };

  /* ---------- barra della libreria ---------- */
  $('lib-cerca').oninput = e => { cerca = e.target.value.trim(); disegna(); };
  $('lib-ordine').value = ordine; $('lib-ordine').onchange = e => { ordine = e.target.value; mem.set('ordine', ordine); disegna(); scrollTo(0, 0); };
  for (const x of $('lib-solo').children) x.onclick = () => { solo = x.dataset.v; tipo = ''; disegna(); };
  $('lib-aggiorna').onclick = () => { if (!D.collegato() || !cartella) return apriDrive(); aggiorna(); };
  $('b-lib').onclick = () => O.vai('libreria');
  O.suVista = v => { if (v === 'libreria') { riordina(); disegna(); scrollTo(0, scorri); if (Date.now() - ultimo > 60e3) aggiorna(); } else { scorri = scrollY; scrollTo(0, 0); } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !O.inBanco() && Date.now() - ultimo > 60e3) aggiorna(); });
  /* Collegato o scollegato da un'altra scheda: questa si riallinea. */
  addEventListener('storage', e => { if (e.key === 'officina-ponte' && !O.inBanco()) location.reload(); });
  addEventListener('online', () => { if (!O.inBanco()) aggiorna(); });

  /* ---------- ciò che serve all'importazione dei fumetti ---------- */
  O.lib = {
    get file() { return file; }, get cartella() { return D.collegato() ? cartella : null; }, aggiorna, apriDrive, miniatura,
    /* Un fumetto appena arrivato su Drive entra in libreria con la copertina già pronta. */
    accogli(f, meta, mini, pagine) {
      toccato = Date.now(); const i = file.findIndex(x => x.id === f.id); if (i < 0) file.push(f); else file[i] = f;
      const s = scheda(f, meta, true, mini, { fogli: { n: pagine, stampa: true } }); schede.set(f.id, s); DB.indice.metti(s); DB.indice.metti({ id: '#elenco', cartella: cartella.id, file }); traPoco();
    },
  };

  /* ---------- installazione ---------- */
  let installa = null;
  const striscia = () => { const s = $('installa'), si = !inHome && !mem.get('nonInstallare') && (installa || iOS && D.collegato()); s.hidden = !si; if (si) { $('in-testo').textContent = installa ? 'Puoi tenere Officina come app, con la sua icona.' : 'Per averla sulla Home dell’iPhone servono due tocchi e il tuo codice.'; $('in-si').textContent = installa ? 'Installa' : 'Mostrami come'; } };
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installa = e; striscia(); });
  addEventListener('appinstalled', () => { installa = null; striscia(); });
  $('in-si').onclick = async () => { if (!installa) return $('d-home').showModal(); installa.prompt(); await installa.userChoice; installa = null; striscia(); };
  $('in-no').onclick = () => { mem.set('nonInstallare', 1); striscia(); };
  $('dh-copia').onclick = e => copia(D.codice(), e.target); $('dh-chiudi').onclick = () => $('d-home').close();

  if ('serviceWorker' in navigator && isSecureContext) {
    navigator.serviceWorker.register('sw.js').then(r => {
      const nuova = () => r.waiting && navigator.serviceWorker.controller && avviso('È pronta una versione nuova di Officina.', 'Aggiorna', () => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); r.waiting.postMessage('attiva'); }, true);
      nuova(); r.addEventListener('updatefound', () => r.installing?.addEventListener('statechange', e => e.target.state === 'installed' && nuova()));
    }).catch(e => console.warn(e));
  }

  /* ---------- avvio ---------- */
  (async () => {
    const m = location.hash.match(/#collega=(.+)/), arrivo = m && D.leggiCodice(decodeURIComponent(m[1])); if (m) history.replaceState({ v: 'libreria' }, '', location.pathname);
    document.body.dataset.vista = 'libreria'; statoDrive();
    const [, ind] = await Promise.all([O.riprendi(), DB.indice.tutti()]);
    for (const x of ind || []) if (x.id === '#elenco') { if (x.cartella === cartella?.id) file = x.file; } else if (x.id === '#nomi') storia = x.voci || []; else schede.set(x.id, x);
    riordina(); disegna(); striscia();
    if (m && !arrivo) avviso('Il codice nel link non è completo. Mostralo di nuovo dall’altro dispositivo.');
    if (arrivo && !D.collegato()) { apriDrive(); await lavora('Collego…', () => entra(arrivo)); striscia(); }
    else if (D.collegato()) { if (arrivo && arrivo.k !== D.leggiCodice(D.codice())?.k) avviso('Questo dispositivo è già collegato. Per usare il nuovo codice, prima scollegalo da «Google Drive».'); if (cartella) await aggiorna(); else await trova(); }
    if (arrivo && D.collegato() && iOS && !inHome) $('d-home').showModal();
  })().catch(e => avviso(spiega(e)));
}
