/* Importa molti fumetti insieme: controlla ogni file, propone il nome, converte in CBZ quando serve e manda tutto su Drive.
   I file non passano dal banco e non restano in memoria: se ne tiene aperto uno alla volta. */
{
  const O = Officina, D = Drive, R = Regole, { M, $, el, mem, peso, num, iOS, avviso, spiega } = O;
  /* stato: 'leggo' → 'pronto' → 'fila' → 'prepara' → 'invio' → 'fatto', oppure 'rotto' (non si apre) o 'errore' (si può riprovare). */
  let righe = [], forma = mem.get('forma') || 'serve', serie = '', lavoro = null, inEsame = false, esito = '';
  const IN_CODA = ['fila', 'prepara', 'invio'], di = s => righe.filter(r => r.stato === s), scelte = () => righe.filter(r => r.si && (r.stato === 'pronto' || r.stato === 'errore'));

  /* Che cosa è già passato da qui. Chi ha centinaia di fumetti li importa a gruppi e svuota la cartella: la volta dopo quelli già importati non sono spuntati. */
  const gia = mem.get('importati') || {}, giorno = d => new Date(d).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
  const ordine = new Intl.Collator('it', { numeric: true }), LIMITE = 100, posto = () => LIMITE - O.lib.file.length;

  /* ---------- nomi ---------- */
  const GENERICA = /^(fumetti?|comics?|manga|downloads?|scaricati|cb[rz]|nuova cartella.*|desktop|documenti|documents|libri|ebooks?)$/i;
  const diCartella = c => { if (!c || GENERICA.test(c.trim())) return ''; const x = R.leggiFumetto(c); return x.series || x.title; };
  /* La serie manca quando il file dice solo «001 - Titolo»: si prova con la cartella, poi la scrive l'utente una volta per tutti. */
  const base = r => ({ ...r.meta, series: r.meta.series || (r.meta.num ? serie.trim() || diCartella(r.file?.cartella) : '') });
  const senzaSerie = () => righe.filter(r => r.stato !== 'rotto' && r.stato !== 'leggo' && r.stato !== 'fatto' && !r.mio && !r.meta.series && r.meta.num && !diCartella(r.file?.cartella));
  function proponi() {
    const l = righe.filter(r => r.meta), pari = R.cifre([...l.map(base), ...O.lib.file.filter(f => R.eFumetto(f)).map(f => R.leggiFumetto(f.name))]);
    for (const r of l) if (!r.mio && !IN_CODA.includes(r.stato) && r.stato !== 'fatto') r.nome = R.nomeFumetto(pari(base(r))) || R.senzaEst(r.file.name);
    /* Doppioni: nella cartella o due volte nell'elenco. */
    const visti = new Map(), su = new Map(O.lib.file.filter(f => R.eFumetto(f)).map(f => [R.chiaveFumetto(f.name), f]));
    for (const r of l) {
      if (r.stato !== 'pronto') continue; const k = R.chiaveFumetto(r.nome + '.cbz'), prima = r.doppio;
      r.doppio = su.has(k) || O.lib.file.some(f => R.eFumetto(f) && f.size === r.file.size) ? 'È già nella cartella' : visti.has(k) ? 'È due volte in questo elenco' : gia[k] ? `Già importato il ${giorno(gia[k])}` : ''; visti.set(k, r);
      if (r.doppio !== prima && !r.toccato) r.si = !r.doppio;
    }
  }
  const converte = r => forma !== 'serve' && (r.tipo !== 'zip' || forma === 'leggeri' || r.disordine || r.strane) || !!(r.disordine || r.strane || r.tipo === 'rar5');
  const estDi = r => converte(r) || r.tipo === 'zip' ? '.cbz' : '.cbr';
  function unico(nome, est) {
    const presi = new Set([...O.lib.file.map(f => f.name), ...righe.filter(r => IN_CODA.includes(r.stato) || r.stato === 'fatto').map(r => r.finale).filter(Boolean)].map(n => n.normalize('NFC').toLowerCase()));
    for (let i = 1; ; i++) { const n = (i > 1 ? `${nome} (${i})` : nome) + est; if (!presi.has(n.normalize('NFC').toLowerCase())) return n; }
  }

  /* ---------- elenco ---------- */
  function nuovaRiga(file) {
    const r = { file, stato: 'leggo', si: true, nome: R.senzaEst(file.name), peso: file.size, p: 0 };
    r.c = el('input', { type: 'checkbox', checked: true, disabled: true, onchange: () => { r.si = r.c.checked; r.toccato = true; mostra(); } });
    r.t = el('input', { type: 'text', value: r.nome, disabled: true, spellcheck: false, autocomplete: 'off', oninput: () => { r.nome = r.t.value; r.mio = true; proponi(); mostra(); } });
    r.t.onblur = () => { r.nome = R.sicuro(r.t.value).slice(0, 180) || R.nomeFumetto(base(r)) || R.senzaEst(file.name); r.t.value = r.nome; };
    r.cop = el('span', { className: 'cop' }); r.sotto = el('small'); r.em = el('em'); r.barra = el('span', { className: 'filo' }, el('span'));
    r.li = el('li', {}, r.c, r.cop, el('div', {}, r.t, r.sotto, r.em, r.barra)); return r;
  }
  const DICO = { leggo: 'Leggo…', fila: 'In attesa', prepara: 'Preparo le pagine…', invio: 'Invio a Drive…', fatto: 'Su Drive' };
  function mostraRiga(r) {
    const fermo = r.stato === 'pronto' || r.stato === 'errore';
    r.c.checked = r.stato === 'fatto' || r.si && r.stato !== 'rotto'; r.c.disabled = !fermo || !!lavoro; r.t.disabled = !fermo || !!lavoro;
    for (const x of [r.c, r.t]) x.setAttribute('aria-label', (x === r.c ? 'Importa ' : 'Nome sul Kobo di ') + r.orig);
    if (r.t !== document.activeElement && r.t.value !== r.nome) r.t.value = r.nome;
    r.sotto.textContent = [r.orig, r.pagine && num(r.pagine, 'pagina', 'pagine'), peso(r.peso)].filter(Boolean).join(' · ');
    const conv = r.stato === 'pronto' && r.si && converte(r) && forma === 'serve' ? r.tipo === 'rar5' ? 'Diventa CBZ: è un RAR recente' : r.disordine ? 'Diventa CBZ: pagine da riordinare' : 'Diventa CBZ: pagine in un formato poco diffuso' : '';
    r.em.textContent = DICO[r.stato] || r.guaio || r.doppio || conv; r.em.classList.toggle('male', !!(r.guaio || r.doppio)); r.li.className = r.stato;
    r.barra.hidden = r.stato !== 'prepara' && r.stato !== 'invio'; r.barra.firstChild.style.transform = `scaleX(${r.p})`;
    if (r.mini && !r.cop.firstChild) { const u = URL.createObjectURL(r.mini); r.cop.append(el('img', { src: u, alt: '', onload: () => URL.revokeObjectURL(u) })); }
  }
  const NOTE = { serve: 'I CBR restano come sono. Diventano CBZ solo quelli che il Kobo potrebbe non aprire o mostrare in disordine.', tutti: 'Le pagine passano in un CBZ, numerate in ordine. Le immagini restano identiche.', leggeri: 'Le pagine più grandi dello schermo del Kobo vengono ridotte: file più piccoli, ma ci vuole più tempo.' };
  function mostra() {
    righe.forEach(mostraRiga);
    const s = scelte(), leggo = di('leggo').length, fatti = di('fatto').length, totale = lavoro ? lavoro.n : 0, ss = senzaSerie().length, dopo = O.lib.file.length + s.length + righe.filter(r => IN_CODA.includes(r.stato)).length;
    const rotti = di('rotto').length, doppi = righe.filter(r => r.stato === 'pronto' && r.doppio && !r.si).length, tutti = doppi && doppi === di('pronto').length && !di('errore').length, resto = lavoro || leggo || esito ? '' : (rotti ? ` ${num(rotti, 'file non si apre', 'file non si aprono')}.` : '') + (doppi && !tutti ? ` ${num(doppi, 'lo hai', 'li hai')} già: ${doppi > 1 ? 'sono' : 'è'} in fondo, senza spunta.` : '');
    $('di-testo').textContent = (lavoro ? lavoro.pausa ? 'Sei senza connessione: riprendo da solo appena torna.' : `Importo il ${Math.min(lavoro.fatti + 1, totale)}° di ${totale}. Puoi chiudere questa finestra, ma tieni aperta l’app${iOS ? ' e lo schermo acceso' : ''}.`
      : leggo ? `Leggo i file, ne mancano ${leggo}…` : esito || (s.length ? `${num(s.length, 'fumetto', 'fumetti')}, ${peso(s.reduce((n, r) => n + r.peso, 0))}. Questi sono i nomi che vedrai sul Kobo: correggili se serve.` : tutti ? 'Li hai già tutti. Spunta quelli che vuoi importare di nuovo.' : 'Scegli almeno un fumetto.')) + resto;
    $('di-serie').hidden = !!lavoro || leggo || !ss && !serie; $('di-s-t').textContent = !ss ? 'Serie' : ss > 1 ? `Serie dei ${ss} fumetti che non ce l’hanno nel nome` : 'Serie del fumetto che non ce l’ha nel nome';
    $('di-forma').hidden = !!lavoro || !s.length; for (const b of $('di-forma').querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.v === forma); $('di-nota').textContent = NOTE[forma];
    const liberi = righe.filter(r => r.stato === 'pronto' || r.stato === 'errore'); $('di-tutti').hidden = !!lavoro || liberi.length < 3; $('di-tutti').textContent = s.length === liberi.length ? 'Togli tutte le spunte' : 'Seleziona tutti';
    $('di-cento').hidden = dopo <= LIMITE; $('di-primi').hidden = !!lavoro || leggo || posto() < 1 || s.length <= posto(); $('di-primi').textContent = posto() > 1 ? `Scegli solo i primi ${posto()}` : 'Scegli solo il primo'; $('di-cento-t').textContent = `Così nella cartella ci sono ${dopo} file, ma da Drive il Kobo ne prende al massimo 100. Importane un gruppo, sincronizza, poi da «Sul Kobo» togli dalla cartella quelli già arrivati.`;
    $('di-ferma').hidden = !lavoro; $('di-si').hidden = !!lavoro || !s.length; $('di-si').disabled = !!leggo;
    $('di-si').textContent = s.length && s.every(r => r.stato === 'errore') ? `Riprova ${num(s.length, 'fumetto', 'fumetti')}` : `Importa ${num(s.length, 'fumetto', 'fumetti')}`;
    $('di-chiudi').textContent = lavoro || fatti || !s.length ? 'Chiudi' : 'Annulla';
    $('imp-striscia').hidden = !lavoro; if (lavoro) $('is-testo').textContent = lavoro.pausa ? 'Importazione in pausa: sei senza connessione.' : `Importo i fumetti: ${lavoro.fatti} di ${totale} su Drive.`;
  }
  let tMostra; const traPoco = () => { tMostra ??= setTimeout(() => { tMostra = null; mostra(); }, 120); };

  /* ---------- lettura dei file scelti ---------- */
  function apri(file) {
    if (!O.lib.cartella) { avviso('Per importare più fumetti insieme collega prima la cartella di Google Drive.'); O.lib.apriDrive(); return; }
    if (!lavoro) { righe = righe.filter(r => r.stato !== 'fatto' && r.stato !== 'rotto'); if (!righe.length) { serie = ''; $('di-s').value = ''; } esito = ''; }
    const presenti = new Set(righe.map(r => r.orig + r.peso)), nuove = file.filter(f => !presenti.has(f.name + f.size)).sort((a, b) => ordine.compare(a.cartella || '', b.cartella || '') || ordine.compare(a.name, b.name)).map(f => Object.assign(nuovaRiga(f), { orig: f.name }));
    righe.push(...nuove); $('di-lista').replaceChildren(...righe.map(r => r.li)); mostra();
    if (!$('d-importa').open) $('d-importa').showModal(); esamina();
  }
  async function esamina() {
    if (inEsame) return; inEsame = true;
    try {
      for (let r; (r = righe.find(r => r.stato === 'leggo'));) {
        try {
          const c = await Fumetti.apri(r.file, r.file.name), mini = await c.leggi(0).then(O.lib.miniatura).catch(() => null);
          Object.assign(r, { meta: c.meta, pagine: c.pagine, tipo: c.archivio, disordine: c.disordine, strane: c.strane, mini, stato: 'pronto' });
        } catch (e) { r.stato = 'rotto'; r.si = false; r.guaio = guaio(e); }
        proponi(); traPoco();
      }
      /* Prima quelli che non si aprono, poi i nuovi per serie e numero, in fondo quelli che ci sono già. Se qualcuno ha già toccato l'elenco, resta fermo. */
      if (!lavoro && !righe.some(r => r.mio || r.toccato || r.stato !== 'pronto' && r.stato !== 'rotto')) { proponi(); const posizione = r => r.stato === 'rotto' ? 0 : r.doppio ? 2 : 1; righe.sort((a, b) => posizione(a) - posizione(b) || ordine.compare(a.nome, b.nome)); proponi(); $('di-lista').replaceChildren(...righe.map(r => r.li)); }
    } finally { inEsame = false; proponi(); mostra(); }
  }
  const guaio = e => e.name === 'NotReadableError' || e.name === 'NotFoundError' ? 'Il file non si legge più: è stato spostato?' : spiega(e);

  /* ---------- importazione ---------- */
  const FERMANO = /^(spazio|chiave|ponte|scollegato|permesso|servizio|assente|fermo)$/;
  async function importa() {
    if (lavoro || inEsame) return;
    const l = scelte(); if (!l.length) return;
    const mio = lavoro = { n: l.length, fatti: 0, stop: new AbortController(), pausa: false, guaio: null, rete: 0 }; esito = '';
    for (const r of l) Object.assign(r, { stato: 'fila', guaio: '', p: 0 });
    mostra(); let luce = null; const accendi = async () => { try { if (!document.hidden) luce = await navigator.wakeLock?.request('screen'); } catch {} }; accendi(); document.addEventListener('visibilitychange', accendi);
    await O.lib.aggiorna();
    /* Mentre un fumetto parte, si prepara il prossimo. Le conversioni vanno una alla volta: occupano molta memoria. */
    let turno = Promise.resolve(); const inTurno = f => { const p = turno.then(f); turno = p.catch(() => {}); return p; };
    const coda = [...l];
    await Promise.all(Array.from({ length: iOS ? 1 : 2 }, async () => { for (let r; !mio.guaio && !mio.stop.signal.aborted && (r = coda.shift());) await uno(r, mio, inTurno, coda); }));
    for (const r of l) if (r.stato === 'fila') r.stato = 'pronto';
    document.removeEventListener('visibilitychange', accendi); luce?.release().catch(() => {});
    const ok = l.filter(r => r.stato === 'fatto').length, no = l.filter(r => r.stato === 'errore').length; lavoro = null;
    esito = [ok ? `${num(ok, 'fumetto è', 'fumetti sono')} su Drive.${ok === l.length ? ' Sul Kobo premi Sincronizza.' : ''}` : 'Nessun fumetto importato.', mio.guaio ? spiega(mio.guaio) : no ? `${num(no, 'non è passato', 'non sono passati')}: puoi riprovare.` : mio.stop.signal.aborted ? 'Mi sono fermato: gli altri restano qui, pronti.' : ''].filter(Boolean).join(' ');
    proponi(); mostra();
    if (!$('d-importa').open) avviso(esito, ok < l.length ? 'Vedi' : null, () => $('d-importa').showModal());
  }
  async function uno(r, mio, inTurno, coda) {
    const segna = (stato, p = 0) => { r.stato = stato; r.p = p; traPoco(); }, avanza = p => { r.p = p; traPoco(); }, ferma = () => { if (mio.stop.signal.aborted) throw new D.Errore('fermo', ''); };
    try {
      let blob = r.file; const est = estDi(r), voluto = R.sicuro(r.nome) || 'Fumetto', nome = r.finale = r.tentato?.voluto === voluto + est ? r.tentato.nome : unico(voluto, est);
      if (converte(r)) blob = await inTurno(async () => {
        ferma(); segna('prepara'); const c = await Fumetti.apri(r.file, r.file.name), { series, num, title } = R.leggiFumetto(nome);
        return Fumetti.salva(c, { meta: { ...r.meta, series, num, title }, leggere: forma === 'leggeri' }, p => { ferma(); avanza(p); });
      });
      ferma(); segna('invio'); const riprova = !!r.tentato; r.tentato = { voluto: voluto + est, nome };
      const f = await D.invia(blob, { nome, riprova, cartella: O.lib.cartella.id, mio: r.mio || undefined, pagine: r.pagine, stop: mio.stop.signal }, avanza);
      O.lib.accogli(f, r.meta, r.mini, r.pagine); gia[R.chiaveFumetto(nome)] = Date.now(); mem.set('importati', gia); mio.fatti++; mio.rete = 0; r.file = null; segna('fatto', 1);
    } catch (e) {
      r.finale = null;
      if (e.tipo === 'fermo') return segna('pronto');
      /* Senza rete si aspetta, poi si riprende dallo stesso fumetto. */
      if (e.tipo === 'rete' && navigator.onLine === false) { mio.pausa = true; segna('fila'); await new Promise(ok => { addEventListener('online', ok, { once: true }); mio.stop.signal.addEventListener('abort', ok, { once: true }); }); mio.pausa = false; coda.unshift(r); traPoco(); return; }
      if (FERMANO.test(e.tipo) || e.tipo === 'rete' && ++mio.rete > 2) mio.guaio ??= e;
      r.guaio = guaio(e); segna('errore');
    }
  }

  /* ---------- comandi ---------- */
  $('di-si').onclick = importa; $('di-ferma').onclick = () => { lavoro?.stop.abort(); };
  $('di-chiudi').onclick = () => $('d-importa').close(); $('is-vedi').onclick = () => $('d-importa').showModal();
  $('d-importa').onclose = () => { if (!lavoro) { righe = []; serie = ''; esito = ''; $('di-lista').replaceChildren(); } };
  $('di-s').oninput = e => { serie = e.target.value; proponi(); mostra(); };
  for (const b of $('di-forma').querySelectorAll('button')) b.onclick = () => { forma = b.dataset.v; mem.set('forma', forma); mostra(); };
  $('di-tutti').onclick = () => { const l = righe.filter(r => r.stato === 'pronto' || r.stato === 'errore'), v = l.some(r => !r.si); l.forEach(r => { r.si = v; r.toccato = true; }); mostra(); };
  $('di-primi').onclick = () => { let n = posto(); for (const r of righe) if (r.stato === 'pronto' || r.stato === 'errore') { r.si = !r.doppio && n-- > 0; r.toccato = true; } mostra(); };
  addEventListener('beforeunload', e => { if (lavoro) { e.preventDefault(); e.returnValue = ''; } });
  /* L'iPhone non conosce l'estensione .cbr e lascerebbe grigi quei file: lì si può scegliere tutto, e l'app controlla. */
  if (iOS) $('f-libri').removeAttribute('accept');
  O.suFumetti = apri;
}
