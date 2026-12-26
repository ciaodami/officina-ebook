/* Libreria: la cartella di Google Drive, sempre in vista. Da qui si aprono i libri e qui tornano, corretti. */
{
  const O = Officina, D = Drive, { M, $, el, mem, peso, num, iOS, DB, avviso, chiedi, spiega, passo, VIETATI } = O;
  const inHome = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const senzaEst = n => n.replace(/(\.kepub)?\.(epub|pdf)$/i, '');

  let cartella = mem.get('cartella'), file = [], schede = new Map(), cerca = '', solo = 'tutti', ordine = mem.get('ordine') || 'recenti', ultimo = 0, scorri = 0, errore = '';
  const icone = new Map();

  /* ---------- cosa manca a un libro ---------- */
  function problemi(f, s) {
    const p = [];
    if (s?.guasto) return [s.guasto];
    if (s) {
      if (!s.titolo || s.titolo === senzaEst(f.name) && /_|\d{3}|\(/.test(s.titolo) || /_|\.(epub|pdf|docx?|indd)$|z-?lib/i.test(s.titolo)) p.push('Titolo da sistemare');
      if (!s.autore || /^(unknown|sconosciuto|autore sconosciuto|anonymous|user|admin)$/i.test(s.autore)) p.push('Senza autore');
      if (!s.cop) p.push('Senza copertina');
    }
    if (VIETATI.test(f.name)) p.push('Nome non accettato dal Kobo');
    return p;
  }

  /* ---------- griglia ---------- */
  const immagine = (id, blob) => { if (!blob) return null; const v = icone.get(id); if (v?.blob === blob) return v.url; if (v) URL.revokeObjectURL(v.url); const url = URL.createObjectURL(blob); icone.set(id, { blob, url }); return url; };
  function tessera({ f, b, s, titolo, autore, note }) {
    const u = b ? b.vista?.url || b.orig?.url || immagine('b' + b.id, b.mini) : s?.mini ? immagine(f.id, s.mini) : null, tipo = /\.pdf$/i.test(f?.name || b?.nome) ? 'PDF' : 'EPUB';
    const segno = b && O.daSalvare(b) ? (b.esempio ? 'Libro di esempio' : b.drive ? 'Modifiche da salvare' : 'Da aggiungere a Drive') : '';
    const t = el('button', { type: 'button', className: 'tess' + (segno ? ' lavoro' : ''), onclick: () => b ? O.scegli(b) : apri(f, t) },
      el('span', { className: 'cop' }, u ? el('img', { src: u, alt: '', loading: 'lazy', decoding: 'async' }) : el('span', { className: 'vuota' + (f && !s ? ' attesa' : '') }, el('b', { textContent: titolo })), tipo === 'PDF' ? el('i', { textContent: 'PDF' }) : null),
      el('b', { textContent: titolo }), el('small', { textContent: autore || 'Autore mancante' }), segno || note.length ? el('em', { textContent: segno || note[0] + (note.length > 1 ? ` +${note.length - 1}` : '') }) : null);
    if (f) t.dataset.id = f.id;
    return t;
  }
  function voci() {
    const l = O.libri.filter(b => !b.drive).map(b => ({ b, titolo: b.meta?.title || senzaEst(b.nome), autore: b.meta?.author, note: [], q: 0 }));
    for (const f of file) {
      const s = schede.get(f.id), b = O.libri.find(x => x.drive?.id === f.id), m = b?.mod ? b.meta : null;
      l.push({ f, s, b, titolo: (m ? m.title : s?.titolo) || senzaEst(f.name), autore: m ? m.author : s?.autore, note: problemi(f, s), q: b?.mod ? 1 : 2 });
    }
    return l;
  }
  const cfr = (a, b) => a.localeCompare(b, 'it', { sensitivity: 'base', numeric: true }), piano = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const cognome = v => v.autore ? M.ordina(M.elenco(v.autore)[0] || '') : '\uffff';
  function disegna() {
    const l = voci(), rotti = l.filter(v => v.note.length).length, q = piano(cerca).split(/\s+/).filter(Boolean);
    let m = l.filter(v => (solo === 'tutti' || v.note.length) && q.every(p => piano(`${v.titolo} ${v.autore || ''} ${v.s?.serie || ''} ${v.f?.name || ''}`).includes(p)));
    m.sort((a, b) => Math.min(a.q, 2) - Math.min(b.q, 2) || (ordine === 'titolo' ? cfr(a.titolo, b.titolo) : ordine === 'autore' ? cfr(cognome(a), cognome(b)) || cfr(a.titolo, b.titolo) : (b.f?.createdTime || '').localeCompare(a.f?.createdTime || '')));
    $('griglia').replaceChildren(...m.map(tessera));
    $('n-sist').textContent = rotti || ''; $('n-sist').hidden = !rotti;
    for (const x of $('lib-solo').children) x.setAttribute('aria-pressed', x.dataset.v === solo);
    const da = file.filter(f => schede.get(f.id)?.ver !== f.ver).length;
    $('lib-conta').textContent = errore || [file.length ? num(file.length, 'libro', 'libri') + (cartella ? ` in «${cartella.nome}»` : '') : '', da && file.length && inLettura ? `leggo titoli e copertine, ne mancano ${da}` : '', m.length !== l.length ? `${m.length} mostrati` : ''].filter(Boolean).join(' · ');
    $('lib-conta').classList.toggle('male', !!errore);
    $('lib-barra').hidden = !l.length && !D.collegato();
    vuota(l, m);
  }
  let tDis; const traPoco = () => { tDis ??= setTimeout(() => { tDis = null; disegna(); }, 250); };
  function vuota(l, m) {
    const v = $('lib-vuota'), di = (t, p, ...b) => { v.replaceChildren(el('h2', { textContent: t }), p ? el('p', { textContent: p }) : '', el('div', { className: 'riga' }, ...b)); v.hidden = false; };
    const bt = (t, f, forte) => el('button', { type: 'button', textContent: t, className: forte ? 'forte' : '', onclick: f });
    v.hidden = true;
    if (!D.collegato()) { di(l.length ? 'Collega la cartella del Kobo' : 'La tua libreria è su Google Drive', 'Collega la cartella «Rakuten Kobo»: qui vedrai tutti i libri, li correggerai e torneranno al loro posto già sistemati.', bt('Collega Google Drive', apriDrive, 1), l.length ? '' : bt('Prova con un libro di esempio', () => O.esempio())); return; }
    if (!cartella) { di('Quale cartella uso?', 'Scegli su Drive la cartella che legge il Kobo.', bt('Scegli la cartella', apriDrive, 1)); return; }
    if (!l.length && ultimo) { di('La cartella è vuota', `In «${cartella.nome}» non ci sono EPUB o PDF.`); return; }
    if (l.length && !m.length) di(solo === 'sistemare' && !cerca ? 'È tutto a posto' : 'Nessun libro trovato', solo === 'sistemare' && !cerca ? 'Titoli, autori e copertine ci sono tutti.' : 'Prova con un’altra parola.');
  }

  /* ---------- aggiornamento dalla cartella ---------- */
  let inCorso = null, inLettura = false;
  function aggiorna() {
    if (!D.collegato() || !cartella) return Promise.resolve();
    return inCorso ??= (async () => {
      $('lib-aggiorna').classList.add('gira');
      try {
        const id = cartella.id, l = await D.elenco(id); if (cartella?.id !== id) return;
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
  async function leggi(f) {
    const s = { id: f.id, ver: f.ver, titolo: '', autore: '', serie: '', cop: false, mini: null, guasto: '' };
    try {
      if (/pdf$/i.test(f.mimeType) || /\.pdf$/i.test(f.name)) {
        const js = await M.lib('pdfjs'), base = { isEvalSupported: false }; let rotto, guaio = new Promise((_, no) => { rotto = no; });
        if (f.size < 1.5e6) base.data = new Uint8Array(await (await D.scarica(f)).arrayBuffer());
        else { const t = new js.PDFDataRangeTransport(f.size, null); t.requestDataRange = (a, z) => D.pezzo(f, a, z - 1).then(u => t.onDataRange(a, u.slice()), rotto); Object.assign(base, { range: t, disableAutoFetch: true, disableStream: true, rangeChunkSize: 131072 }); }
        const c = js.getDocument(base);
        try {
          const d = await Promise.race([c.promise, guaio]), { info = {} } = await Promise.race([d.getMetadata(), guaio]);
          s.titolo = M.pulisci(info.Title); s.autore = M.pulisci(info.Author);
          s.mini = await M.inBlob(await Promise.race([M.paginaPdf({ doc: d }, 1, 320, 480), guaio]), 'image/jpeg', .82); s.cop = true;
        } catch (e) { if (e?.name !== 'PasswordException') throw e; s.guasto = 'Protetto da password'; } finally { guaio.catch(() => {}); c.destroy(); }
      } else {
        const z = await D.archivio(f), x = await M.scheda(z);
        s.titolo = x.meta.title; s.autore = x.meta.author; s.serie = x.meta.series; s.cop = !!x.cop.path;
        if (s.cop) s.mini = await miniatura(new Blob([await z.files[x.cop.path].async('uint8array')], { type: x.cop.type })).catch(() => null);
      }
    } catch (e) {
      if (e instanceof D.Errore) throw e;
      s.guasto = e instanceof M.Problema && /DRM/.test(e.message) ? 'Protetto da DRM' : 'Non si apre'; if (!(e instanceof M.Problema)) console.warn(f.name, e);
    }
    return s;
  }
  let giro = 0;
  async function indicizza() {
    const g = ++giro, coda = file.filter(f => schede.get(f.id)?.ver !== f.ver).sort((a, b) => b.createdTime.localeCompare(a.createdTime));
    if (!coda.length) return; inLettura = true; disegna();
    await Promise.all([1, 2, 3].map(async () => {
      for (let f; g === giro && (f = coda.shift());) {
        try { const s = await leggi(f); if (g !== giro) return; schede.set(f.id, s); DB.indice.metti(s); traPoco(); }
        catch (e) { if (e.tipo === 'assente') continue; coda.length = 0; if (g === giro && e.tipo !== 'rete') { errore = spiega(e); } return; }
      }
    }));
    if (g === giro) { inLettura = false; disegna(); }
  }

  /* ---------- apertura ---------- */
  const dati = f => ({ id: f.id, nome: f.name, ver: f.ver || D.versione(f), url: f.webViewLink || '', bloccato: f.capabilities?.canEdit === false });
  let aperto = null;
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
      const f = await O.prodotto(b), nome = O.nomeFile(b); let id = b.drive?.id, ora = null;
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
        if (ora.name === nome) { b.mod = false; b.drive = dati(ora); O.salva(b, 1); avviso('Non c’è nulla da salvare: su Drive il libro è già così.'); return false; }
        const f2 = await D.rinomina(id, nome); b.mod = false; return fatto(b, f2);
      }
      if (ora && !mem.get('avvisato')) {
        if (await chiedi('Sostituisco il libro su Drive', 'Il file prende il posto di quello che c’è adesso. Google conserva di solito la versione di prima per 30 giorni: la ritrovi in Controllo, «Versioni precedenti».', [['Annulla', ''], ['Sostituisci', 'si', 1]]) !== 'si') return false;
        mem.set('avvisato', 1);
      }
      /* Le modifiche fatte durante l'invio rimettono il segno da sole. */
      b.mod = false;
      try { return await fatto(b, await D.invia(f, { id, nome, cartella: cartella.id }, p => di(`Invio ${peso(f.size)} a Drive… ${Math.round(p * 100)}%`))); }
      catch (e) { b.mod = true; throw e; }
    } finally { b.inInvio = false; di(''); if (!O.inBanco()) { riordina(); disegna(); } }
  }
  async function fatto(b, f) {
    b.drive = dati(f); b.salvato = true; b.esempio = false; b.fname = null; O.salva(b, 1);
    const m = O.finale(b), c = b.vista || b.orig, s = { id: f.id, ver: f.ver, titolo: m.title, autore: m.author, serie: m.series, cop: !!c, mini: c ? await miniatura(c.blob).catch(() => b.mini) : null, guasto: '' };
    schede.set(f.id, s); DB.indice.metti(s);
    const i = file.findIndex(x => x.id === f.id); if (i < 0) file.push(f); else file[i] = f;
    DB.indice.metti({ id: '#elenco', cartella: cartella.id, file });
    O.scaffale(); if (b === O.cur) O.barra(); return true;
  }
  async function avvia(lista) {
    if (!D.collegato() || !cartella) return apriDrive();
    await O.occupato('Preparo il file…', async () => {
      let n = 0; for (const b of lista) { try { if (await salva(b)) n++; } catch (e) { avviso(spiega(e)); return; } }
      if (n) avviso(n > 1 ? `${n} libri salvati su Drive. Sul Kobo premi Sincronizza.` : 'Salvato su Drive. Sul Kobo premi Sincronizza.');
    });
  }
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
  const dico = (t, male) => { const s = $('dd-stato'); s.textContent = t || ''; s.hidden = !t; s.classList.toggle('male', !!male); };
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
    D.scollega(); cartella = null; mem.set('cartella', null); file = []; giro++; inLettura = false; for (const k of schede.keys()) DB.indice.via(k); schede = new Map(); DB.indice.via('#elenco'); statoDrive(); disegna();
  };

  /* ---------- barra della libreria ---------- */
  $('lib-cerca').oninput = e => { cerca = e.target.value.trim(); disegna(); };
  $('lib-ordine').value = ordine; $('lib-ordine').onchange = e => { ordine = e.target.value; mem.set('ordine', ordine); disegna(); };
  for (const x of $('lib-solo').children) x.onclick = () => { solo = x.dataset.v; disegna(); };
  $('lib-aggiorna').onclick = () => { if (!D.collegato() || !cartella) return apriDrive(); aggiorna(); };
  $('b-lib').onclick = () => O.vai('libreria');
  O.suVista = v => { if (v === 'libreria') { riordina(); disegna(); scrollTo(0, scorri); if (Date.now() - ultimo > 60e3) aggiorna(); } else { scorri = scrollY; scrollTo(0, 0); } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !O.inBanco() && Date.now() - ultimo > 60e3) aggiorna(); });
  addEventListener('online', () => { if (!O.inBanco()) aggiorna(); });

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
      const nuova = () => r.waiting && navigator.serviceWorker.controller && avviso('È pronta una versione nuova di Officina.', 'Aggiorna', () => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); r.waiting.postMessage('attiva'); });
      nuova(); r.addEventListener('updatefound', () => r.installing?.addEventListener('statechange', e => e.target.state === 'installed' && nuova()));
    }).catch(e => console.warn(e));
  }

  /* ---------- avvio ---------- */
  (async () => {
    const m = location.hash.match(/#collega=(.+)/), arrivo = m && D.leggiCodice(decodeURIComponent(m[1])); if (m) history.replaceState({ v: 'libreria' }, '', location.pathname);
    document.body.dataset.vista = 'libreria'; statoDrive();
    const [, ind] = await Promise.all([O.riprendi(), DB.indice.tutti()]);
    for (const x of ind || []) if (x.id === '#elenco') { if (x.cartella === cartella?.id) file = x.file; } else schede.set(x.id, x);
    riordina(); disegna(); striscia();
    if (m && !arrivo) avviso('Il codice nel link non è completo. Mostralo di nuovo dall’altro dispositivo.');
    if (arrivo && !D.collegato()) { apriDrive(); await lavora('Collego…', () => entra(arrivo)); striscia(); }
    else if (D.collegato()) { if (arrivo && arrivo.k !== D.leggiCodice(D.codice())?.k) avviso('Questo dispositivo è già collegato. Per usare il nuovo codice, prima scollegalo da «Google Drive».'); if (cartella) await aggiorna(); else await trova(); }
    if (arrivo && D.collegato() && iOS && !inHome) $('d-home').showModal();
  })().catch(e => avviso(spiega(e)));
}
