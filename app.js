/* Interfaccia dell'Officina ebook. Ogni testo che arriva da un libro o da Drive entra con textContent. */
{
  const M = Motore, $ = i => document.getElementById(i);
  const el = (t, p = {}, ...f) => { const e = document.createElement(t); for (const k in p) k === 'aria' ? Object.entries(p.aria).forEach(([a, v]) => e.setAttribute('aria-' + a, v)) : e[k] = p[k]; e.append(...f.filter(x => x != null)); return e; };
  const mem = { get(k) { try { return JSON.parse(localStorage.getItem('officina-' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('officina-' + k, JSON.stringify(v)); } catch {} } };
  const peso = n => n < 1e6 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' MB';
  const GROSSO = 60 * 1048576;
  const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  /* ---------- archivio nel browser ---------- */
  const DB = (() => {
    const apri = new Promise((ok, no) => { try { const r = indexedDB.open('officina-ebook', 2); r.onupgradeneeded = () => { for (const n of ['libri', 'indice']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); } catch (e) { no(e); } });
    apri.catch(() => {});
    const fai = async (dove, modo, f) => { try { const d = await apri; return await new Promise((ok, no) => { const r = f(d.transaction(dove, modo).objectStore(dove)); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); } catch { return null; } };
    const armadio = n => ({ tutti: () => fai(n, 'readonly', s => s.getAll()), metti: x => fai(n, 'readwrite', s => s.put(x)), via: id => fai(n, 'readwrite', s => s.delete(id)) });
    return { ...armadio('libri'), indice: armadio('indice') };
  })();

  /* ---------- stato ---------- */
  let libri = [], cur = null, scheda = 'dettagli';
  const CAMPI = ['title', 'author', 'sort', 'series', 'num', 'lang', 'date', 'publisher', 'isbn', 'tags', 'desc'];
  const L = Object.assign({ modo: 'lib', modello: 'libra', fs: 15, bn: false }, mem.get('lettore'), { sez: 0, pag: 0, pagine: 1, giro: 0 });
  const KOBO = { libra: { w: 404, h: 538, tasti: 1, colore: 1 }, sage: { w: 461, h: 614, tasti: 1 }, elipsa: { w: 594, h: 792 }, clara: { w: 343, h: 463 } };

  let tAvviso;
  function avviso(t, azione, fai, resta) {
    const a = $('avviso'), b = a.lastElementChild;
    a.firstElementChild.textContent = t; b.hidden = !azione; b.textContent = azione || ''; b.onclick = () => { a.hidden = true; fai(); };
    a.hidden = false; clearTimeout(tAvviso); if (!resta) tAvviso = setTimeout(() => a.hidden = true, azione ? 9000 : 6000);
  }
  const spiega = e => e instanceof M.Problema || e instanceof Drive.Errore ? e.message : (console.error(e), 'Qualcosa non ha funzionato con questo file. Riprova, o ricaricalo.');
  function chiedi(titolo, testo, scelte) {
    return new Promise(ok => {
      const d = $('d-chiedi'); $('dc-t').textContent = titolo; $('dc-p').textContent = testo;
      $('dc-b').replaceChildren(...scelte.map(([t, v, f]) => el('button', { type: 'button', textContent: t, className: f ? 'forte' : '', onclick: () => { d.returnValue = v; d.close(v); } })));
      d.onclose = () => ok(d.returnValue || ''); d.returnValue = ''; d.showModal();
    });
  }

  /* ---------- libri: aggiunta, apertura, salvataggio ---------- */
  const nuovo = (blob, nome) => ({ id: crypto.randomUUID?.() || String(Math.random()), blob, nome, cop: { tipo: 'originale', fit: 'intera', pos: 50, stile: 'campo', colore: 'rosso' }, opts: { ripara: true, leggere: false, serie: false, pdfCop: 'inserisci' }, fname: null, drive: null, mod: false, est: nome.match(Regole.EST)?.[0] || '' });

  function pronto(b) {
    return b.pronto ??= (async () => {
      const c = b.core = await M.apri(b.blob, b.nome);
      b.kind = c.kind;
      b.meta ??= { ...c.meta };
      /* Libri rimasti sul banco da quando più autori si separavano con «;». */
      if (/;/.test(b.meta.author) && b.meta.author !== c.meta.author) { b.meta.author = Regole.firma(b.meta.author); b.meta.sort = b.meta.sort && M.elenco(b.meta.sort).join(' & '); }
      if (c.kind === 'epub') {
        const p = c.cop.path;
        b.orig = p ? await misura(new Blob([await c.zip.files[p].async('uint8array')], { type: c.cop.type })).catch(() => null) : null;
        b.pEsame = M.esamina(c, f => { b.avanza = f; if (b === cur) controlli(); }).then(() => { b.avanza = null; if (b === cur) { controlli(); if (L.modo === 'pag') sezione(); } });
        b.pEsame.catch(e => console.error(e));
      } else if (c.kind === 'fumetto') b.orig = await misura(await c.leggi(0));
      else {
        const t = await M.paginaPdf(c, 1, 900, 1200);
        b.orig = { blob: await M.inBlob(t), w: t.width, h: t.height }; b.orig.url = URL.createObjectURL(b.orig.blob);
      }
      return b;
    })().catch(e => { b.pronto = null; throw e; });
  }

  const passo = t => { $('esito').textContent = t; $('lib-passo').textContent = t; $('lib-passo').hidden = !t; };
  /* Un fumetto solo si apre sul banco. Se sono tanti vanno dritti su Drive, uno alla volta: ci pensa importa.js. */
  let suFumetti = null;
  async function aggiungi(files) {
    let lista = [...files]; const fum = lista.filter(f => Regole.eFumetto(f.name));
    if (suFumetti && fum.length && lista.length > 1) { suFumetti(fum); lista = lista.filter(f => !fum.includes(f)); }
    if (!lista.length) return;
    let primo = null; const errori = [];
    for (const f of lista) {
      passo(`Apro ${f.name}…`);
      const b = nuovo(f, f.name);
      try { await pronto(b); await copertina(b); libri.push(b); primo ??= b; salva(b, 1); } catch (e) { errori.push(`${f.name}: ${spiega(e)}`); }
    }
    passo('');
    if (primo) { libri = libri.filter(b => !b.esempio || (DB.via(b.id), false)); await scegli(primo); }
    if (errori.length) await chiedi(errori.length > 1 ? `${errori.length} file non caricati` : 'File non caricato', errori.join('\n\n'), [['Ho capito', 'ok', 1]]);
  }

  const tSalva = new Map();
  function salva(b, subito) {
    clearTimeout(tSalva.get(b.id));
    tSalva.set(b.id, setTimeout(() => {
      const { id, blob, nome, kind, meta, opts, fname, drive, mod, est, esempio, mini } = b;
      if (!libri.includes(b)) return;
      DB.metti({ id, blob, nome, kind, meta, opts, fname, drive, mod, est, esempio, mini, cop: { ...b.cop }, quando: b.quando ??= Date.now() });
    }, subito ? 0 : 500));
  }
  const cambiato = b => { b.mod = true; salva(b); };
  const daSalvare = b => b.mod || !b.drive;
  const togli = b => { const i = libri.indexOf(b); if (i >= 0) libri.splice(i, 1); clearTimeout(tSalva.get(b.id)); DB.via(b.id); if (cur === b) { cur = null; L.giro++; } return i; };

  /* ---------- Libreria o banco: una vista alla volta, con il tasto Indietro che funziona ---------- */
  let suVista = () => {};
  const inBanco = () => document.body.dataset.vista === 'banco';
  function mostraVista(v) { if (document.body.dataset.vista === v) return; document.body.classList.remove('zoom'); document.body.dataset.vista = v; suVista(v); }
  function vai(v) {
    if (v === 'banco') { if (!inBanco()) history.pushState({ v }, ''); mostraVista(v); }
    else if (history.state?.v === 'banco') history.back(); else mostraVista(v);
  }
  addEventListener('popstate', () => { const b = history.state?.v === 'banco'; if (b && !cur) { history.back(); return; } mostraVista(b ? 'banco' : 'libreria'); });

  async function scegli(b) {
    cur = b; L.sez = L.pag = 0; L.giro++; vai('banco');
    scaffale(); $('attesa').hidden = false;
    try { await pronto(b); } catch (e) { avviso(spiega(e)); return; }
    if (cur !== b) return;
    for (const e of document.querySelectorAll('[data-per]')) e.hidden = !e.dataset.per.includes(b.kind);
    /* Nei fumetti la serie viene prima del titolo, come nel nome. */
    if (b.kind === 'fumetto') $('r-titolo').before($('r-volume')); else $('r-serie').before($('r-volume'));
    modulo(); await copertina(b); if (cur !== b) return;
    schedaCopertina(); controlli(); barra(); scaffale();
    if (L.modo === 'pag') sezione(); else libreria();
  }

  function scaffale() {
    $('libri').replaceChildren(...libri.map(b => {
      const u = b.vista?.url || b.orig?.url || b.miniUrl || (b.mini && (b.miniUrl = URL.createObjectURL(b.mini)));
      const stato = b.esempio ? 'Libro di esempio' : !b.drive ? 'Da aggiungere a Drive' : b.mod ? 'Modifiche da salvare' : (b.meta?.author || (b.kind === 'fumetto' ? 'Fumetto' : 'Autore mancante'));
      return el('button', { type: 'button', className: 'libro', onclick: () => b !== cur && scegli(b), aria: { current: b === cur } },
        u ? el('img', { src: u, alt: '' }) : el('span', { className: 'vuota' }), el('span', {}, el('b', { textContent: titoloDi(b) }), el('small', { textContent: stato })));
    }));
    $('b-tutti').hidden = libri.filter(b => daSalvare(b) && !b.esempio).length < 2;
    $('scaffale').classList.toggle('solo', libri.length < 2);
  }

  /* ---------- dettagli ---------- */
  const LINGUE = { it: 'Italiano', en: 'Inglese', fr: 'Francese', es: 'Spagnolo', de: 'Tedesco', pt: 'Portoghese', ca: 'Catalano', la: 'Latino', el: 'Greco', ru: 'Russo', pl: 'Polacco', nl: 'Olandese', ja: 'Giapponese', zh: 'Cinese' };
  function modulo() {
    const b = cur, s = $('m-lang'), v = b.meta.lang, bl = b.core.blocco;
    s.replaceChildren(new Option('Non indicata', ''), ...Object.entries(LINGUE).map(([k, n]) => new Option(n, k)));
    for (const x of new Set([v, b.core.meta.lang])) if (x && !LINGUE[x]) s.append(new Option((LINGUE[x.slice(0, 2).toLowerCase()] || 'Codice') + ` (${x})`, x));
    for (const k of CAMPI) $('m-' + k).value = b.meta[k] || '';
    $('o-serie').checked = b.opts.serie;
    for (const i of ['blocco', 'blocco2']) { $(i).hidden = !bl; $(i).textContent = bl || ''; }
    for (const e of $('p-dettagli').elements) e.disabled = !!bl;
    const { n, stampa } = b.core.fogli || {}; $('m-pagine').textContent = n ? (stampa ? n : 'circa ' + n) : 'Non si sa'; $('pag-come').textContent = !n || b.kind !== 'epub' ? '' : stampa ? 'dell’edizione a stampa' : 'stima';
    esempioOrdine(); CAMPI.forEach(segna);
  }
  /* Se l'ordine è vuoto si legge in grigio come andrebbe scritto. */
  const esempioOrdine = () => { $('m-sort').placeholder = M.ordinaAutori(cur.meta.author) || 'Pallino, Pinco & Caio, Tizio'; };
  function segna(k) {
    const c = document.querySelector(`.c[data-k=${k}]`), o = cur.core.meta[k] || '', mod = (cur.meta[k] || '') !== o;
    c.classList.toggle('mod', mod);
    let r = c.querySelector('.rip');
    if (!mod) return r?.remove();
    if (!r) { r = el('button', { type: 'button', className: 'rip' }, el('span'), el('u', { textContent: 'ripristina' })); r.onclick = () => { $('m-' + k).value = cur.core.meta[k] || ''; imposta(k, cur.core.meta[k] || ''); $('m-' + k).focus(); }; c.append(r); }
    r.firstChild.textContent = o ? `Prima: ${o.length > 90 ? o.slice(0, 90) + '…' : o} · ` : 'Prima era vuoto · ';
  }
  let tCop;
  function imposta(k, v, daCampo) {
    const b = cur, prima = b.meta.author;
    b.meta[k] = k === 'desc' ? v : v.replace(/\s+/g, ' ');
    if (!daCampo) $('m-' + k).value = b.meta[k];
    /* L'ordinamento segue l'autore finché non lo si scrive a mano. */
    if (k === 'author' && b.kind === 'epub' && (!b.meta.sort || b.meta.sort === M.ordinaAutori(prima, b.meta.sort) || b.meta.sort === b.core.meta.sort)) {
      const o = b.core.meta; b.meta.sort = v === o.author && Regole.ordineGiusto(v, o.sort) ? o.sort : M.ordinaAutori(v); $('m-sort').value = b.meta.sort; segna('sort');
    }
    if (k === 'author') esempioOrdine(); segna(k); dopo();
  }
  function dopo() {
    const b = cur; cambiato(b); barra(); scaffale(); controlli(); if (L.modo === 'lib') libreria();
    $('a-cerca').href = 'https://www.google.com/search?udm=2&q=' + encodeURIComponent([titoloDi(b), b.meta.author, b.kind === 'fumetto' ? 'copertina fumetto' : 'copertina libro'].filter(Boolean).join(' '));
    if (b.cop.tipo === 'crea') { clearTimeout(tCop); tCop = setTimeout(() => cambiaCop({}), 350); }
  }
  for (const k of CAMPI) $('m-' + k).addEventListener('input', e => imposta(k, e.target.value, true));
  /* Chi scrive «;» o «&» per abitudine trova la virgola che vuole il Kobo. */
  $('m-author').addEventListener('change', e => { if (/;|\s&\s/.test(e.target.value)) sistemaAutori(); });
  $('m-sort').addEventListener('change', e => { if (/;/.test(e.target.value)) imposta('sort', M.elenco(e.target.value).join(' & ')); });
  const sistemaAutori = () => { const { author: a, sort: s } = cur.meta; imposta('author', Regole.firma(a, s)); if (cur.kind === 'epub') imposta('sort', M.ordinaAutori(a, s)); };
  $('p-dettagli').addEventListener('submit', e => e.preventDefault());
  $('o-serie').onchange = e => { cur.opts.serie = e.target.checked; dopo(); };

  const frase = s => { const t = s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim(), b = t === t.toUpperCase() || t === t.toLowerCase() ? t.toLowerCase() : t; return b.replace(/^[^\p{L}]*\p{L}/u, x => x.toUpperCase()).replace(/([.!?:]\s+)(\p{L})/gu, (_, a, c) => a + c.toUpperCase()); };
  const nomi = s => frase(s).split(' ').map((p, i) => i && /^(de|di|da|del|della|von|van|la|le|e)$/i.test(p) ? p.toLowerCase() : p.replace(/(^|['’.-])(\p{L})/gu, (_, a, c) => a + c.toUpperCase())).join(' ');
  $('q-maiusc').onclick = () => { if (cur.kind === 'fumetto') imposta('series', nomi(cur.meta.series)); imposta('title', frase(cur.meta.title)); imposta('author', Regole.autori(cur.meta.author, cur.meta.sort).map(nomi).join(', ')); };
  $('q-scambia').onclick = () => { const { title: t, author: a } = cur.meta; imposta('title', a); imposta('author', t); };
  $('q-nome').onclick = () => {
    if (cur.kind === 'fumetto') { const x = Regole.leggiFumetto(cur.nome, cur.core.cartella); for (const k of ['series', 'num', 'title']) imposta(k, x[k]); return; }
    let n = Regole.senzaEst(cur.nome).replace(/_/g, ' ').replace(/(\s*[\[(][^\])]*[\])])+\s*$/, '').replace(/\s+/g, ' ').trim();
    const p = n.split(/\s+[-–—]\s+/);
    if (p.length > 1) { imposta('author', p.pop()); imposta('title', p.join(' - ')); avviso('Se titolo e autore sono invertiti, premi «Scambia titolo e autore».'); }
    else { imposta('title', n); avviso('Dal nome del file ho ricavato solo il titolo.'); }
  };

  const finale = b => {
    const m = {}; for (const k in b.meta) m[k] = k === 'desc' ? (b.meta[k] || '').trim() : M.pulisci(b.meta[k]);
    if (b.kind === 'epub' && b.opts.serie && m.series) m.title = `${m.title} (${m.series}${m.num ? ' ' + m.num : ''})`;
    return m;
  };
  const nomeSicuro = s => Regole.sicuro(s).slice(0, 190).trim();
  const daScheda = b => (b.kind === 'fumetto' ? Regole.nomeFumetto(finale(b)) : Regole.nomeDa(finale(b).title, b.meta.author, b.meta.sort)) || 'Libro';
  /* Un CBR non si può riscrivere: se cambia qualcosa che sta dentro il file, il fumetto diventa un CBZ. Serie, numero e titolo stanno nel nome. */
  const altri = (b, l) => { const m = finale(b); return l.some(k => (m[k] || '') !== (b.core.meta[k] || '')); };
  const rifatto = b => !!b.core && (b.opts.cbz || b.opts.leggere || b.cop.tipo !== 'originale' || b.cop.fit !== 'intera' || altri(b, ['author', 'publisher', 'date', 'lang', 'tags', 'desc']) || !!b.core.xml && altri(b, ['series', 'num', 'title']));
  const estFumetto = b => !b.core ? b.est : rifatto(b) || b.core.archivio === 'zip' ? '.cbz' : '.cbr';
  /* Dove si parla del libro: di un fumetto conta il nome del file, perché è quello che mostra il Kobo. */
  const titoloDi = b => b.kind === 'fumetto' ? Regole.senzaEst(nomeFile(b)) : b.meta?.title || b.nome;
  /* Un libro che sta già su Drive tiene il suo nome finché non lo si cambia, a meno che i nomi automatici siano accesi. */
  let nomeAuto = () => null;
  const nomeMio = b => b.fname == null ? !!b.drive?.mio : nomeSicuro(b.fname) !== daScheda(b);
  const nomeFile = b => b.kind === 'fumetto' ? (b.fname != null ? nomeSicuro(b.fname) || 'Fumetto' : b.drive && !(b.core && altri(b, ['series', 'num', 'title'])) ? Regole.senzaEst(b.drive.nome) : daScheda(b)) + estFumetto(b)
    : b.drive && b.fname == null ? nomeAuto(b) || b.drive.nome : (b.fname == null ? daScheda(b) : nomeSicuro(b.fname) || 'Libro') + (b.est || '.' + b.kind);

  /* ---------- copertina ---------- */
  function misura(blob) {
    return new Promise((ok, no) => { const url = URL.createObjectURL(blob), i = new Image(); i.onload = () => ok({ blob, url, img: i, w: i.naturalWidth || 600, h: i.naturalHeight || 800 }); i.onerror = () => { URL.revokeObjectURL(url); no(new M.Problema('Questa immagine non si apre. Prova con un file JPG o PNG.')); }; i.src = url; });
  }
  const COLORI = {
    rosso: ['Rosso', '#c4122f', '#fff', '#8f0b20'], notte: ['Blu notte', '#1b2d55', '#fff', '#f0b93a'], petrolio: ['Petrolio', '#0d5a63', '#fff', '#8ccfc9'],
    senape: ['Senape', '#e0a21b', '#17191a', '#a86f05'], grigio: ['Grigio e-ink', '#d5d6d3', '#17191a', '#c4122f'], nero: ['Nero', '#17191a', '#fff', '#666c70'],
  };
  const STILI = { campo: 'Tipografica', etichetta: 'Etichetta', motivo: 'Motivo' };
  function righe(g, t, font, w, h, max, min) {
    for (let s = max; ; s -= 6) {
      g.font = font.replace('$', s); const out = []; let r = '';
      for (const p of t.split(' ')) { const x = r ? r + ' ' + p : p; if (g.measureText(x).width > w && r) { out.push(r); r = p; } else r = x; }
      out.push(r);
      if (s <= min || (out.length * s * 1.1 <= h && out.every(x => g.measureText(x).width <= w))) return { s, out };
    }
  }
  async function disegna(stile, colore, m, scala = 1) {
    await Promise.all(['700 60px Literata', '600 40px "Hanken Grotesk"'].map(f => document.fonts.load(f).catch(() => {})));
    const c = M.tela(1200 * scala, 1600 * scala), g = c.getContext('2d'), [, bg, fg, alt] = COLORI[colore];
    g.scale(scala, scala); g.fillStyle = bg; g.fillRect(0, 0, 1200, 1600);
    const T = m.title || 'Senza titolo', A = m.author, S = m.series ? m.series + (m.num ? ', ' + m.num : '') : '', F = '700 $px Literata, Georgia, serif', U = '600 $px "Hanken Grotesk", sans-serif';
    const scrivi = (t, x, y, w, h, max, min, f, col, al = 'left') => { const { s, out } = righe(g, t, f, w, h, max, min); g.fillStyle = col; g.textAlign = al; g.textBaseline = 'top'; out.forEach((r, i) => g.fillText(r, x, y + i * s * 1.1, w)); return out.length * s * 1.1; };
    if (stile === 'campo') {
      g.fillStyle = alt; g.beginPath(); g.arc(1200, 1600, 620, 0, 7); g.fill();
      if (S) scrivi(S, 100, 110, 1000, 60, 46, 30, U, fg);
      scrivi(T, 100, 200, 1000, 820, 172, 60, F, fg); scrivi(A, 100, 1360, 820, 150, 62, 36, U, fg);
    } else if (stile === 'etichetta') {
      g.strokeStyle = fg; g.globalAlpha = .13; g.lineWidth = 3; for (let y = 8; y < 1600; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(1200, y); g.stroke(); } g.globalAlpha = 1;
      g.fillStyle = alt; g.fillRect(0, 0, 90, 1600); g.fillStyle = '#fbfbf8'; g.fillRect(200, 260, 890, 760); g.strokeStyle = '#17191a'; g.lineWidth = 5; g.strokeRect(226, 286, 838, 708);
      const h = scrivi(T, 645, 370, 740, 390, 118, 48, F, '#17191a', 'center'); scrivi(A, 645, 370 + Math.max(h + 50, 330), 740, 130, 52, 32, U, '#17191a', 'center'); if (S) scrivi(S, 645, 910, 740, 50, 38, 26, U, '#17191a', 'center');
    } else {
      let n = 7; for (const x of T) n = (n * 31 + x.codePointAt(0)) >>> 0;
      for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) {
        n = (Math.imul(n, 1664525) + 1013904223) >>> 0; const k = n >>> 28, a = k & 3, X = x * 200, Y = y * 200;
        g.fillStyle = k & 4 ? alt : fg; g.globalAlpha = k & 8 ? 1 : .22; g.beginPath(); g.moveTo(X + (a % 3 ? 200 : 0), Y + (a > 1 ? 200 : 0)); g.arc(X + (a % 3 ? 200 : 0), Y + (a > 1 ? 200 : 0), 200, [0, .5, 1, 1.5][a] * Math.PI, ([0, .5, 1, 1.5][a] + .5) * Math.PI); g.fill();
      }
      g.globalAlpha = 1; g.fillStyle = bg; g.fillRect(0, 1000, 1200, 600);
      scrivi(T, 80, 1060, 1040, 330, 120, 46, F, fg); scrivi((S ? S + ' · ' : '') + A, 80, 1450, 1040, 80, 50, 30, U, fg);
    }
    return c;
  }
  function adatta(src, w, h, fit, pos) {
    if (fit === 'intera') { const k = Math.min(1, 1440 / w, 1920 / h), c = M.tela(w * k, h * k), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height); return c; }
    const W = 1200, H = 1600, c = M.tela(W, H), g = c.getContext('2d'), k = fit === 'riempi' ? Math.max(W / w, H / h) : Math.min(W / w, H / h), p = fit === 'riempi' ? pos / 100 : .5;
    const t = M.tela(1, 1), tg = t.getContext('2d'); tg.fillStyle = '#fff'; tg.fillRect(0, 0, 1, 1); tg.drawImage(src, 0, 0, w, Math.max(1, h * .02), 0, 0, 1, 1);
    const [r, v, z] = tg.getImageData(0, 0, 1, 1).data; g.fillStyle = `rgb(${r},${v},${z})`; g.fillRect(0, 0, W, H);
    g.imageSmoothingQuality = 'high'; g.drawImage(src, (W - w * k) * p, (H - h * k) * p, w * k, h * k); return c;
  }
  const datiCop = b => b.kind === 'fumetto' && !b.meta.title ? { ...b.meta, title: [b.meta.series, b.meta.num].filter(Boolean).join(' '), series: '' } : { ...b.meta };
  /* null = la copertina resta quella del file */
  async function copertina(b) {
    const c = b.cop, m = b.meta, chiave = JSON.stringify([c.tipo, c.fit, c.pos, c.n, c.tipo === 'crea' && [c.stile, c.colore, m.title, m.author, m.series, m.num]]);
    if (b.copChiave === chiave) return b.vista;
    let t = null;
    if (c.tipo === 'crea') t = await disegna(c.stile, c.colore, datiCop(b));
    else {
      const s = c.tipo === 'originale' ? (c.fit === 'intera' ? null : b.orig) : await misura(c.blob);
      if (s) { s.img ??= (await misura(s.blob)).img; t = adatta(s.img, s.w, s.h, c.fit, c.pos); }
    }
    const v = t && { blob: await M.inBlob(t), w: t.width, h: t.height };
    if (v) v.url = URL.createObjectURL(v.blob);
    b.copChiave = chiave; b.vista = v;
    const u = v || b.orig;
    if (u) { const i = v ? t : (b.orig.img ??= (await misura(b.orig.blob)).img), x = M.tela(126, 168), k = Math.max(126 / u.w, 168 / u.h); x.getContext('2d').drawImage(i, (126 - u.w * k) / 2, (168 - u.h * k) / 2, u.w * k, u.h * k); b.mini = await M.inBlob(x, 'image/jpeg', .8); b.miniUrl = null; }
    return v;
  }
  async function cambiaCop(x) {
    const b = cur; Object.assign(b.cop, x);
    try { await copertina(b); } catch (e) { b.cop.tipo = 'originale'; await copertina(b); avviso(spiega(e)); }
    cambiato(b); if (b !== cur) return;
    schedaCopertina(1); scaffale(); controlli(); barra(); if (L.modo === 'pag') { L.sez = L.pag = 0; sezione(); } else libreria();
  }
  const daFile = async f => { if (cur.core.blocco) return avviso(cur.core.blocco); try { await misura(f); } catch (e) { return avviso(spiega(e)); } cambiaCop({ tipo: 'file', blob: f, n: (cur.cop.n || 0) + 1 }); };

  let giroCop = 0;
  async function schedaCopertina(leggera) {
    const b = cur, c = b.cop, bl = !!b.core.blocco;
    for (const x of $('p-copertina').querySelectorAll('button,input')) x.disabled = bl;
    $('c-orig').disabled = bl || (c.tipo === 'originale' && c.fit === 'intera');
    $('c-orig').hidden = !b.orig;
    for (const x of $('adatta').children) x.setAttribute('aria-pressed', x.dataset.v === c.fit);
    $('adatta').previousElementSibling.hidden = $('adatta').hidden = c.tipo === 'crea' || (c.tipo === 'originale' && !b.orig);
    $('r-pos').hidden = $('adatta').hidden || c.fit !== 'riempi'; $('pos').value = c.pos;
    $('r-pdf').hidden = b.kind === 'epub'; $('r-pdf-t').textContent = b.kind === 'pdf' ? 'Nel PDF la copertina è la prima pagina' : 'Nei fumetti la copertina è la prima pagina'; $('pc-i').checked = b.opts.pdfCop === 'inserisci'; $('pc-s').checked = !$('pc-i').checked;
    for (const x of $('colori').children) x.setAttribute('aria-pressed', c.tipo === 'crea' && x.dataset.v === c.colore);
    const m = datiCop(b);
    $('stili').replaceChildren(...await Promise.all(Object.keys(STILI).map(async s => el('button', { type: 'button', disabled: bl, title: STILI[s], onclick: () => cambiaCop({ tipo: 'crea', stile: s }), aria: { label: 'Copertina ' + STILI[s], pressed: c.tipo === 'crea' && c.stile === s } }, await disegna(s, c.colore, m, .22)))));
    if (cur !== b || leggera && $('interne').dataset.id === b.id) { segnaInterne(); return; }
    const giro = ++giroCop, vecchio = () => giro !== giroCop, q = $('interne'); q.dataset.id = b.id; q.replaceChildren();
    $('h-interne').textContent = b.kind === 'pdf' ? 'Pagine del PDF' : b.kind === 'fumetto' ? 'Pagine del fumetto' : 'Immagini nel libro';
    $('altra').hidden = b.kind === 'epub' || b.core.pagine <= 12; $('n-pag').max = b.core.pagine || 1;
    const metti = (id, nodo, nome, prendi) => { if (vecchio()) return; const x = el('button', { type: 'button', disabled: bl, onclick: async () => cambiaCop({ tipo: 'libro', blob: await prendi(), n: id }), aria: { label: nome } }, nodo); x.dataset.n = id; q.append(x); segnaInterne(); };
    if (b.kind !== 'epub') for (let i = 1; i <= Math.min(12, b.core.pagine) && !vecchio(); i++) { const t = await paginaDi(b, i, 180, 240).catch(() => null); if (t) metti('p' + i, t, 'Pagina ' + i, () => paginaCop(b, i)); }
    else {
      let n = 0;
      for (const x of b.core.st.manifest.filter(x => x.ok && M.eImg(x))) {
        if (n >= 80 || vecchio()) break;
        const f = new Blob([await b.core.zip.files[x.path].async('uint8array')], { type: x.type }); if (f.size < 4000 && !/svg/.test(x.type)) continue;
        const i = await misura(f).catch(() => null); if (!i || i.w < 180 || i.h < 180) continue;
        n++; metti(x.path, i.img, M.base(x.path), async () => f);
      }
      if (!n && !vecchio()) q.append(el('p', { textContent: 'In questo libro non ci sono immagini adatte.' }));
    }
  }
  const segnaInterne = () => { for (const x of $('interne').querySelectorAll('button')) x.setAttribute('aria-pressed', cur?.cop.tipo === 'libro' && cur.cop.n === x.dataset.n); };
  const paginaDi = (b, n, larg, alt) => b.kind === 'pdf' ? M.paginaPdf(b.core, n, larg, alt) : Fumetti.pagina(b.core, n, larg, alt);
  const paginaCop = async (b, n) => b.kind === 'fumetto' ? b.core.leggi(n - 1) : M.inBlob(await M.paginaPdf(b.core, n, 1440, 1920), 'image/jpeg', .92);
  $('b-npag').onclick = async () => { const n = Math.round(+$('n-pag').value); if (!(n >= 1 && n <= cur.core.pagine)) return avviso(`Scegli una pagina da 1 a ${cur.core.pagine}.`); cambiaCop({ tipo: 'libro', blob: await paginaCop(cur, n), n: 'p' + n }); };
  $('f-img').onchange = e => { if (e.target.files[0]) daFile(e.target.files[0]); e.target.value = ''; };
  $('c-orig').onclick = () => cambiaCop({ tipo: 'originale', fit: 'intera', pos: 50 });
  for (const x of $('adatta').children) x.onclick = () => cambiaCop({ fit: x.dataset.v });
  $('pos').oninput = e => { clearTimeout(tCop); const v = +e.target.value; tCop = setTimeout(() => cambiaCop({ pos: v }), 120); };
  for (const x of document.getElementsByName('pdfcop')) x.onchange = () => { cur.opts.pdfCop = x.value; cambiato(cur); if (L.modo === 'pag') sezione(); };
  $('colori').append(...Object.entries(COLORI).map(([k, [n, bg]]) => { const x = el('button', { type: 'button', title: n, onclick: () => cambiaCop({ tipo: 'crea', colore: k }), aria: { label: n } }); x.dataset.v = k; x.style.background = bg; return x; }));

  /* ---------- controllo ---------- */
  const SEGNI = { ok: 'M5 12.5l4.5 4.5L19 7.5', fix: 'M5 12.5l4.5 4.5L19 7.5', warn: 'M12 6v8M12 17.6v.4', err: 'M7 7l10 10M17 7L7 17' };
  const icona = s => { const n = 'http://www.w3.org/2000/svg', v = document.createElementNS(n, 'svg'), c = document.createElementNS(n, 'circle'), p = document.createElementNS(n, 'path'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); for (const [k, x] of [['cx', 12], ['cy', 12], ['r', 10.5]]) c.setAttribute(k, x); c.setAttribute('fill', s === 'warn' || s === 'err' ? 'currentColor' : 'none'); c.setAttribute('stroke', 'currentColor'); p.setAttribute('d', SEGNI[s]); p.setAttribute('fill', 'none'); p.setAttribute('stroke', s === 'warn' || s === 'err' ? 'var(--pan)' : 'currentColor'); p.setAttribute('stroke-width', '2.2'); p.setAttribute('stroke-linecap', 'round'); v.append(c, p); return v; };
  const pagineDi = f => f?.n ? (f.stampa ? '' : 'circa ') + num(f.n, 'pagina', 'pagine') : '';
  const num = (n, u, p) => `${n} ${n === 1 ? u : p}`;
  function esami(b) {
    if (b.kind === 'fumetto') return esamiFumetto(b);
    const m = b.meta, c = b.core, e = c.esame, r = [], di = (s, t, d, vai) => r.push({ s, t, d, vai });
    if (!m.title) di('err', 'Manca il titolo', 'Sul Kobo comparirebbe il nome del file.', 'title');
    if (!m.author && !c.blocco) di('warn', 'Manca l’autore', 'Il libro non si troverà cercando per autore.', 'author');
    if (m.author && !c.blocco) {
      const giusto = Regole.firma(m.author, m.sort);
      if (giusto !== M.pulisci(m.author)) di('warn', 'Autori da scrivere come li legge il Kobo', `Nome e cognome, separati da una virgola: ${giusto}`, 'autori');
      else if (b.kind === 'epub' && !Regole.ordineGiusto(giusto, m.sort)) di('warn', 'Ordine degli autori da sistemare', `Diventa: ${M.ordinaAutori(m.author, m.sort)}`, 'autori');
      if (c.riunire) di('fix', Regole.autori(giusto, m.sort).length > 1 ? 'Autori riuniti in un solo campo' : 'Autore messo al primo posto', 'Il Kobo legge solo il primo nome scritto nel libro. Salvando, si vede quello giusto.');
    }
    if (b.kind === 'epub' && !m.lang) di('warn', 'Manca la lingua', 'Serve per il dizionario e la sillabazione.', 'lang');
    if (Regole.anno(m.date) && !/^\d{4}(-\d\d(-\d\d)?)?$/.test(M.pulisci(m.date))) di('warn', 'Data di pubblicazione non standard', 'Scrivi solo l’anno (1983) oppure AAAA-MM-GG.', 'date');
    if (!c.blocco) {
      const no = [['tags', 'il genere', m.tags], ['publisher', 'l’editore', m.publisher], ['date', 'la data', Regole.anno(m.date)], ['desc', 'la descrizione', Regole.trama(m.desc)]].filter(x => !x[2]);
      if (no.length) { const t = no.map(x => x[1]), u = t.pop(); di('warn', no.length > 1 ? `Mancano ${t.join(', ')} e ${u}` : `Manca ${u}`, 'Servono a ritrovare e riconoscere il libro.', no[0][0]); }
    }
    const cv = b.vista || b.orig;
    if (!cv) di('warn', 'Manca la copertina', 'Caricane una o creala qui.', 'copertina');
    else if (b.kind === 'epub' && cv.h < 600) di('warn', 'Copertina a bassa risoluzione', `${cv.w} × ${cv.h} pixel: sul Kobo apparirà sgranata.`, 'copertina');
    else di('ok', b.vista ? 'Copertina nuova pronta' : 'Copertina presente', `${cv.w} × ${cv.h} pixel`);
    if (b.kind === 'pdf') {
      di('ok', num(c.pagine, 'pagina', 'pagine'), '');
      if (c.blocco) di('warn', 'PDF non modificabile', c.blocco);
      di(c.testo > 40 ? 'ok' : 'warn', c.testo > 40 ? 'Il testo è selezionabile' : 'Sembra una scansione', c.testo > 40 ? '' : 'Le pagine sono immagini: niente ricerca, dizionario o sottolineature.');
    } else {
      if (!e) di('warn', b.avanza ? `Controllo i capitoli… ${Math.round(b.avanza * 100)}%` : 'Controllo i capitoli…', '');
      else {
        const er = [...(e.errori || new Map())], fixed = b.opts.ripara;
        if (!er.length && !e.codifica.length) di('ok', `${num(e.capitoli, 'capitolo', 'capitoli')} senza errori`, '');
        const ri = er.filter(([p]) => e.rotti.has(p)), no = er.filter(([p]) => !e.rotti.has(p));
        if (ri.length) di(fixed ? 'fix' : 'err', fixed ? `${num(ri.length, 'capitolo riparato', 'capitoli riparati')}` : `${num(ri.length, 'capitolo con errori', 'capitoli con errori')}`, ri.slice(0, 4).map(([p, x]) => `${M.base(p)}, ${x}`).join(' · '), { p: ri[0][0] });
        if (no.length) di('err', `${num(no.length, 'capitolo danneggiato', 'capitoli danneggiati')}`, 'Non riesco a ripararli da solo: ' + no.map(([p]) => M.base(p)).join(', '), { p: no[0][0] });
        if (e.codifica.length) di(fixed ? 'fix' : 'warn', fixed ? 'Codifica del testo convertita in UTF‑8' : 'Codifica del testo non standard', num(e.codifica.length, 'capitolo', 'capitoli') + ': controlla che gli accenti siano corretti.', { p: e.codifica[0] });
        if (e.persi.length) di(fixed ? 'fix' : 'warn', fixed ? 'Riferimenti a file inesistenti rimossi' : 'Riferimenti a file inesistenti', e.persi.slice(0, 5).map(x => M.base(x.path)).join(', '));
        if (e.mancanti.length) di('warn', num(e.mancanti.length, 'immagine mancante', 'immagini mancanti'), e.mancanti.slice(0, 5).map(x => M.base(x.img)).join(', '), { p: e.mancanti[0].doc });
        if (e.vuoti.length) di('warn', num(e.vuoti.length, 'pagina vuota', 'pagine vuote'), e.vuoti.slice(0, 5).map(M.base).join(', '), { p: e.vuoti[0] });
      }
      di(c.toc.length ? 'ok' : 'warn', c.toc.length ? `Indice con ${num(c.toc.length, 'voce', 'voci')}` : 'Il libro non ha un indice', c.toc.length ? '' : 'Potrai comunque sfogliarlo pagina per pagina.');
      if (!c.mimetypeOk || c.senzaContainer || c.opfRiparato) di('fix', 'Struttura del file corretta', 'L’archivio non rispettava lo standard EPUB.');
    }
    if (b.blob.size > GROSSO) di('warn', `File pesante: ${peso(b.blob.size)}`, 'Sul Kobo potrebbe aprirsi lentamente.' + (b.kind === 'epub' ? ' Prova a ridurre le immagini qui sotto.' : ''));
    if (VIETATI.test(nomeFile(b))) di('warn', 'Il nome del file ha caratteri che il Kobo non accetta', 'Vanno tolti: | " : ? < >', 'nome');
    return perGravita(r);
  }
  const perGravita = r => { const p = { err: 0, warn: 1, fix: 2, ok: 3 }; return r.sort((x, y) => p[x.s] - p[y.s]); };
  function esamiFumetto(b) {
    const c = b.core, r = [], di = (s, t, d, vai) => r.push({ s, t, d, vai }), nuovo = rifatto(b), cv = b.vista || b.orig;
    di('ok', `Sul Kobo si chiamerà «${titoloDi(b)}»`, 'Nei fumetti il Kobo mostra il nome del file.');
    if (!Regole.nomeFumetto(b.meta)) di('err', 'Mancano serie e titolo', 'Scrivine almeno uno: diventa il nome del file.', 'title');
    if (cv.h < 600) di('warn', 'Copertina a bassa risoluzione', `${cv.w} × ${cv.h} pixel: sul Kobo apparirà sgranata.`, 'copertina'); else di('ok', b.vista ? 'Copertina nuova pronta' : 'La copertina è la prima pagina', `${cv.w} × ${cv.h} pixel`);
    di('ok', num(c.pagine, 'pagina', 'pagine'), '');
    if (c.disordine) nuovo ? di('fix', 'Pagine numerate in ordine', '') : di('warn', 'Le pagine potrebbero uscire in disordine', 'I loro nomi non sono in ordine alfabetico. Come CBZ vengono rinumerate, le immagini restano identiche.', 'cbz');
    if (c.archivio === 'rar5') nuovo ? di('fix', 'Diventa un CBZ, che si apre ovunque', '') : di('warn', 'CBR di tipo recente (RAR5)', 'Molti lettori non lo aprono. Come CBZ non ci sono rischi e le immagini restano identiche.', 'cbz');
    if (c.strane) nuovo ? di('fix', num(c.strane, 'pagina convertita', 'pagine convertite') + ' in JPEG', '') : di('warn', num(c.strane, 'pagina', 'pagine') + ' in un formato poco diffuso', 'WebP, AVIF o BMP: il Kobo potrebbe non mostrarle.', 'cbz');
    if (!nuovo && b.est && estFumetto(b) !== b.est.toLowerCase()) di(b.drive && nomeFile(b) !== b.drive.nome && !b.mod ? 'warn' : 'fix', `L’estensione giusta è ${estFumetto(b)}`, `Il file si chiama ${b.est}, ma dentro è un altro formato.`, b.drive && !b.mod ? 'nome' : null);
    if (b.blob.size > GROSSO * 3) b.opts.leggere ? di('fix', 'Pagine ridotte allo schermo del Kobo', `Ora pesa ${peso(b.blob.size)}.`) : di('warn', `File pesante: ${peso(b.blob.size)}`, 'Sul Kobo potrebbe sfogliarsi lentamente. Prova a ridurre le pagine qui sotto.');
    if (VIETATI.test(nomeFile(b))) di('warn', 'Il nome del file ha caratteri che il Kobo non accetta', 'Vanno tolti: | " : ? < >', 'nome');
    return perGravita(r);
  }
  const VIETATI = /[|":?<>]/;
  function controlli() {
    const b = cur; if (!b?.core) return;
    const r = esami(b), n = r.filter(x => x.s === 'err' || (x.s === 'warn' && !/^Controllo i/.test(x.t))).length;
    $('n-avvisi').hidden = !n; $('n-avvisi').textContent = n;
    $('esiti').replaceChildren(...r.map(x => el('li', { className: x.s }, icona(x.s), el('div', {}, el('b', { textContent: x.t }), x.d ? el('small', { textContent: x.d }) : null),
      x.vai ? el('button', { type: 'button', textContent: x.vai.p ? 'Guarda' : 'Sistema', onclick: () => x.vai.p ? guarda(x.vai.p) : x.vai === 'autori' ? sistemaAutori() : x.vai === 'nome' ? nomina(Regole.senzaEst(nomeFile(cur))) : x.vai === 'cbz' ? $('o-cbz').click() : x.vai === 'copertina' ? mostra('copertina') : (mostra('dettagli'), $('m-' + x.vai).focus()) }) : null)));
    $('o-ripara').checked = b.opts.ripara; $('o-leggere').checked = b.opts.leggere; $('o-cbz').checked = !!b.opts.cbz || b.opts.leggere; $('o-cbz').disabled = b.opts.leggere;
    if (b.kind === 'fumetto') $('r-cbz').hidden = b.core.archivio === 'zip' && !b.core.disordine && !b.core.strane;
  }
  $('o-cbz').onchange = e => { cur.opts.cbz = e.target.checked; cambiato(cur); controlli(); barra(); };
  $('o-ripara').onchange = e => { cur.opts.ripara = e.target.checked; cambiato(cur); controlli(); if (L.modo === 'pag') sezione(); };
  $('o-leggere').onchange = async e => {
    const b = cur, s = $('esito'); b.opts.leggere = e.target.checked; cambiato(b);
    if (b.kind === 'fumetto') { controlli(); barra(); if (b.opts.leggere) avviso('Riduco le pagine quando salvi: per un fumetto lungo ci vuole qualche decina di secondi.'); return; }
    if (b.opts.leggere && !b.core.leggere) { await M.alleggerisci(b.core, f => s.textContent = `Riduco le immagini… ${Math.round(f * 100)}%`); s.textContent = ''; }
    if (b.opts.leggere) { const n = b.core.leggere.size; if (!n) avviso('Le immagini sono già della misura giusta.'); else avviso(`${num(n, 'immagine ridotta', 'immagini ridotte')}. Nuovo peso: ${peso((await prodotto(b)).size)}, prima ${peso(b.blob.size)}.`); }
    if (b === cur && L.modo === 'pag') sezione();
  };
  $('b-togli').onclick = () => {
    const b = cur, i = togli(b); vai('libreria');
    avviso(b.drive ? `Modifiche a «${titoloDi(b)}» annullate. Il file su Drive non è cambiato.` : `«${titoloDi(b)}» tolto dal banco.`, 'Annulla', () => { libri.splice(i, 0, b); salva(b, 1); scegli(b); });
  };
  async function guarda(p) { const v = await vista(cur), i = v.sez.findIndex(x => x === p); L.modo = 'pag'; L.sez = Math.max(0, i); L.pag = 0; modi(); mostra('anteprima'); sezione(); }

  /* ---------- lettore ---------- */
  async function vista(b) {
    const c = await copertina(b), k = [b.copChiave, b.opts.ripara, b.opts.leggere, !!b.core.esame].join();
    if (b.lettura?.k !== k) { b.lettura?.v.url?.forEach(u => URL.revokeObjectURL(u)); const v = await M.vista(b.core, { meta: finale(b), cop: c, ripara: b.opts.ripara, leggere: b.opts.leggere }); v.url = new Map(); b.lettura = { k, v }; }
    return b.lettura.v;
  }
  const indirizzo = async (v, p, tipo) => { if (!v.url.has(p)) v.url.set(p, URL.createObjectURL(new Blob([await v.zip.files[p].async('uint8array')], { type: tipo || v.st.manifest.find(m => m.path === p)?.type || '' }))); return v.url.get(p); };
  const caratteri = new Set();
  async function stile(v, da, t, liv = 0) {
    t = t.replace(/<!--|-->|<!\[CDATA\[|\]\]>/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@charset[^;]*;|@namespace[^;]*;/gi, '');
    for (const m of [...t.matchAll(/@import\s+(?:url\()?\s*['"]?([^'")\s;]+)['"]?\)?[^;]*;/gi)]) { const p = v.ha(M.risolvi(da, m[1])); t = t.replace(m[0], p && liv < 4 ? await stile(v, p, (await v.leggi(p)).t, liv + 1) : ''); }
    for (const m of [...t.matchAll(/@font-face\s*{([^}]*)}/gi)]) {
      t = t.replace(m[0], ''); const g = n => m[1].match(new RegExp(n + '\\s*:\\s*([^;]+)', 'i'))?.[1].trim().replace(/^['"]|['"]$/g, ''), p = v.ha(M.risolvi(da, m[1].match(/url\(\s*['"]?([^'")]+)/)?.[1] || '')), f = g('font-family');
      if (!p || !f || cur.core.offuscati?.has(p) || caratteri.has(cur.id + p)) continue;
      caratteri.add(cur.id + p);
      try { const x = new FontFace(f, await v.zip.files[p].async('arraybuffer'), { weight: g('font-weight') || 'normal', style: g('font-style') || 'normal' }); await x.load(); document.fonts.add(x); } catch {}
    }
    for (const m of [...t.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)]) { if (/^data:/.test(m[2])) continue; const p = v.ha(M.risolvi(da, m[2])); t = t.replace(m[0], p ? `url("${await indirizzo(v, p)}")` : 'none'); }
    return t.replace(/:root\b/g, 'html').replace(/([\d.]+)rem\b/g, 'calc(var(--fs)*$1)').replace(/([\d.]+)vh\b/g, 'calc(var(--ch)*$1/100)').replace(/([\d.]+)vw\b/g, 'calc(var(--cw)*$1/100)');
  }

  const ombra = $('pag').attachShadow({ mode: 'open' });
  let pdfNodo = null;
  async function sezione(dove = {}) {
    const b = cur, giro = ++L.giro, k = KOBO[L.modello]; modi();
    const t = setTimeout(() => { if (giro === L.giro) $('attesa').hidden = false; }, 180);
    try {
      if (b.kind !== 'epub') await pdf(b, giro, k); else await epub(b, giro, k, dove);
    } catch (e) { if (giro === L.giro) { ombra.replaceChildren(); avviso(spiega(e)); } }
    clearTimeout(t); if (giro === L.giro) $('attesa').hidden = true;
  }
  async function pdf(b, giro, k) {
    const c = await copertina(b), extra = c && b.opts.pdfCop === 'inserisci' ? 1 : 0, tot = b.core.pagine + extra;
    L.sez = Math.max(0, Math.min(L.sez, tot - 1)); L.pag = 0; L.pagine = 1; L.tot = tot;
    let n; if (c && L.sez === 0) { n = el('img', { src: c.url, alt: 'Copertina' }); await n.decode(); } else n = await paginaDi(b, L.sez + 1 - extra, k.w * 2, k.h * 2);
    if (giro !== L.giro) return;
    const s = el('style', { textContent: 'img,canvas{position:absolute;inset:0;margin:auto;width:100%;height:100%;object-fit:contain}' });
    ombra.replaceChildren(s, n); pdfNodo = n;
    const q = $('capitolo'); if (q.length !== tot || q.dataset.id !== b.id + extra) { q.dataset.id = b.id + extra; q.replaceChildren(...Array.from({ length: tot }, (_, i) => new Option(i === 0 && c ? 'Copertina' : `Pagina ${i + 1}`, i))); }
    q.value = L.sez; $('dove').textContent = `Pagina ${L.sez + 1} di ${tot}`;
  }
  async function epub(b, giro, k, { ancora, fine } = {}) {
    const v = await vista(b); if (giro !== L.giro) return;
    L.tot = v.sez.length; L.sez = Math.max(0, Math.min(L.sez, L.tot - 1));
    const p = v.sez[L.sez], html = M.versoHtml((await v.leggi(p)).t), grezzo = new DOMParser().parseFromString(html, 'text/html'), P = await M.lib('purify'), css = [];
    for (const e of grezzo.querySelectorAll('link[href],style')) {
      if (e.localName === 'style') css.push(await stile(v, p, e.textContent));
      else if (/stylesheet/i.test(e.rel) && !/alternate/i.test(e.rel)) { const f = v.ha(M.risolvi(p, e.getAttribute('href'))); if (f) css.push(await stile(v, f, (await v.leggi(f)).t)); }
    }
    const albero = P.sanitize(html, { WHOLE_DOCUMENT: true, RETURN_DOM: true, FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'video', 'audio'], FORBID_ATTR: ['srcset'] });
    for (const x of M.immagini(albero, p)) {
      const f = v.ha(x.path);
      if (!f) { if (!/^data:/.test(x.h)) x.e.replaceWith(el('span', { className: 'officina-manca', textContent: 'Immagine mancante: ' + M.base(x.h) })); continue; }
      const u = await indirizzo(v, f); if (x.e.localName === 'img') x.e.src = u; else { x.e.removeAttribute('href'); x.e.setAttributeNS(M.XL, 'xlink:href', u); }
    }
    const mx = Math.round(k.w * .075), mt = Math.round(k.h * .055), w = k.w - 2 * mx, h = k.h - 2 * mt - 14, gap = 2 * mx;
    const stileBase = el('style', { textContent: `:host{--fs:${L.fs}px;--cw:${w}px;--ch:${h}px}.f{position:absolute;left:${mx}px;top:${mt}px;width:${w}px;height:${h}px;column-width:${w}px;column-gap:${gap}px;column-fill:auto}html{display:block;font:${L.fs}px/1.45 Literata,Georgia,serif;color:#111;hyphens:auto;overflow-wrap:break-word}head{display:none}body{display:block;margin:0}h1,h2,h3,h4{line-height:1.2;break-after:avoid;hyphens:none}img,svg{break-inside:avoid}` });
    const stileFine = el('style', { textContent: `html,body{height:auto!important;min-height:0!important;width:auto!important;max-width:none!important;position:static!important;float:none!important;overflow:visible!important;columns:auto!important;transform:none!important;background:none!important}html{font-size:${L.fs}px!important;margin:0!important;padding:0!important}img,svg,image{max-width:100%!important;max-height:${h}px!important;object-fit:contain}*{animation:none!important;transition:none!important}.officina-manca{display:block;border:1.5px dashed #777;padding:12px;margin:8px 0;font:500 13px/1.3 "Hanken Grotesk",sans-serif;color:#444;text-indent:0;text-align:center;overflow-wrap:anywhere}` });
    const f = el('div', { className: 'f', lang: b.meta.lang || '' }, albero);
    if (giro !== L.giro) return;
    ombra.replaceChildren(stileBase, ...css.map(t => el('style', { textContent: t })), stileFine, f);
    await Promise.all([...f.querySelectorAll('img')].map(i => i.decode?.().catch(() => {}))); await document.fonts.ready;
    if (giro !== L.giro) return;
    L.passo = w + gap; L.flusso = f; L.pagine = Math.max(1, Math.round((f.scrollWidth + gap) / L.passo));
    if (fine) L.pag = L.pagine - 1;
    if (ancora) { const a = f.querySelector('#' + CSS.escape(ancora)); if (a) { const z = f.getBoundingClientRect(), s = z.width / w || 1; L.pag = Math.max(0, Math.floor((a.getBoundingClientRect().left - z.left) / s / L.passo + .01)); } }
    const q = $('capitolo'); q.dataset.id = b.id; q.replaceChildren(...v.voci.map((x, i) => new Option('\u2003'.repeat(Math.min(x.l, 3)) + x.t, i)));
    const qui = v.voci.findIndex(x => x.i === L.sez), esatta = ancora ? v.voci.findIndex(x => x.i === L.sez && x.hash === ancora) : -1; q.value = esatta < 0 ? qui : esatta;
    gira();
  }
  function gira() { L.pag = Math.max(0, Math.min(L.pag, L.pagine - 1)); L.flusso.style.transform = `translateX(${-L.pag * L.passo}px)`; $('dove').textContent = `Pagina ${L.pag + 1} di ${L.pagine}, parte ${L.sez + 1} di ${L.tot}`; }
  function sfoglia(d) {
    if (!cur?.core) return;
    if (L.modo === 'lib') { if (d > 0) { L.modo = 'pag'; L.sez = L.pag = 0; sezione(); } return; }
    if (cur.kind === 'epub' && L.pag + d >= 0 && L.pag + d < L.pagine) { L.pag += d; return gira(); }
    if (L.sez + d < 0) { L.modo = 'lib'; modi(); return libreria(); }
    if (L.sez + d >= L.tot) return;
    L.sez += d; L.pag = 0; sezione({ fine: d < 0 });
  }
  function libreria() {
    const b = cur, m = finale(b), c = b.vista || b.orig, u = c?.url;
    $('lib').replaceChildren(el('header', {}, el('span', { textContent: 'La mia libreria' }), el('span', { textContent: b.kind === 'fumetto' ? estFumetto(b).slice(1).toUpperCase() : b.kind.toUpperCase() })),
      el('figure', {}, u ? el('img', { src: u, alt: 'Copertina' }) : el('div', { className: 'manca', textContent: 'Senza copertina: il Kobo mostrerà un riquadro vuoto' })),
      el('div', {}, el('h3', { textContent: b.kind === 'fumetto' ? titoloDi(b) : m.title || nomeFile(b) }), el('p', { textContent: b.kind === 'fumetto' ? '' : m.author || 'Autore sconosciuto' }), el('small', { textContent: [b.kind !== 'fumetto' && m.series && m.series + (m.num ? ' ' + m.num : ''), m.publisher, pagineDi(b.core.fogli), m.date.slice(0, 4), peso(b.blob.size)].filter(Boolean).join(' · ') })));
    $('dove').textContent = 'Come apparirà nella libreria'; $('attesa').hidden = true; $('capitolo').dataset.id = ''; $('capitolo').replaceChildren(new Option('Copertina e dettagli'));
  }
  function modi() {
    const lib = L.modo === 'lib'; $('lib').hidden = !lib; $('pag').hidden = lib;
    $('v-lib').setAttribute('aria-pressed', lib); $('v-pag').setAttribute('aria-pressed', !lib);
    $('corpo').hidden = lib || !!cur && cur.kind !== 'epub'; $('capitolo').disabled = lib; if (lib) L.giro++;
    mem.set('lettore', { modo: L.modo, modello: L.modello, fs: L.fs, bn: L.bn });
  }
  function telaio() {
    const k = KOBO[L.modello], s = $('schermo'), d = $('kobo'), p = $('palco'); s.style.width = k.w + 'px'; s.style.height = k.h + 'px'; d.classList.toggle('senza', !k.tasti);
    const bn = L.bn || !k.colore; s.className = bn ? 'bn' : 'colore'; $('bn').checked = bn; $('bn').disabled = !k.colore && L.modello !== 'clara';
    const w = d.offsetWidth, h = d.offsetHeight, z = Math.min((p.clientWidth - 4) / w, (p.clientHeight - 26) / h, document.body.classList.contains('zoom') ? 2 : 1.25);
    if (z > 0) { d.style.transform = `scale(${z})`; $('misura').style.width = w * z + 'px'; $('misura').style.height = h * z + 'px'; }
  }
  KOBO.clara.colore = 1;
  $('modello').value = L.modello;
  $('modello').onchange = e => { L.modello = e.target.value; modi(); telaio(); if (L.modo === 'pag') sezione(); if (L.modello === 'clara') avviso('Clara non è tra i modelli che leggono da Google Drive: usa «Scarica» e copia il file via USB.'); };
  $('bn').onchange = e => { L.bn = e.target.checked; modi(); telaio(); };
  const zoom = si => { document.body.classList.toggle('zoom', si); $('b-zoom').title = si ? 'Riduci' : 'Ingrandisci'; $('b-zoom').setAttribute('aria-label', $('b-zoom').title); $('b-zoom').setAttribute('aria-pressed', si); telaio(); $('palco').focus({ preventScroll: true }); };
  $('b-zoom').onclick = () => zoom(!document.body.classList.contains('zoom'));
  addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('zoom') && !document.querySelector('dialog[open]')) zoom(false); });
  $('v-lib').onclick = () => { L.modo = 'lib'; modi(); libreria(); };
  $('v-pag').onclick = () => { L.modo = 'pag'; sezione(); };
  $('p-av').onclick = $('k-av').onclick = () => sfoglia(1); $('p-in').onclick = $('k-in').onclick = () => sfoglia(-1);
  $('capitolo').onchange = async e => { const i = +e.target.value; if (cur.kind !== 'epub') { L.sez = i; return sezione(); } const x = (await vista(cur)).voci[i]; L.sez = x.i; L.pag = 0; sezione({ ancora: x.hash }); };
  const corpo = d => { L.fs = Math.max(10, Math.min(26, L.fs + d)); modi(); sezione(); };
  $('c-meno').onclick = () => corpo(-1.5); $('c-piu').onclick = () => corpo(1.5);
  $('palco').onkeydown = e => { const d = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 }[e.key]; if (d) { e.preventDefault(); sfoglia(d); } };
  $('schermo').onclick = e => { if (L.modo === 'lib') return sfoglia(1); const r = $('schermo').getBoundingClientRect(); sfoglia(e.clientX < r.left + r.width * .35 ? -1 : 1); };
  ombra.addEventListener('click', async e => {
    const a = e.target.closest?.('a[href]'); if (!a) return; e.preventDefault(); e.stopPropagation();
    const h = a.getAttribute('href'), v = await vista(cur), da = v.sez[L.sez], p = v.ha(M.risolvi(da, h)), i = v.sez.indexOf(p);
    if (i < 0) return avviso(/^https?:/i.test(h) ? 'Collegamento esterno: ' + h : 'Questo collegamento non porta a nessuna pagina del libro.');
    L.sez = i; L.pag = 0; sezione({ ancora: decodeURIComponent(h.split('#')[1] || '') });
  });
  const oss = new ResizeObserver(telaio); oss.observe($('palco'));

  /* ---------- schede ---------- */
  function mostra(t) {
    scheda = t; const largo = matchMedia('(min-width:900px)').matches; const ultima = () => { const u = mem.get('scheda'); return ['dettagli', 'copertina', 'controllo'].includes(u) ? u : 'dettagli'; };
    if (t === 'anteprima') { if (largo) t = ultima(); } else mem.set('scheda', t);
    $('banco').dataset.t = t;
    for (const x of $('schede').children) x.setAttribute('aria-selected', x.dataset.t === t);
    for (const n of ['dettagli', 'copertina', 'controllo']) $('p-' + n).hidden = n !== t;
    telaio();
  }
  for (const x of $('schede').children) x.onclick = () => mostra(x.dataset.t);
  matchMedia('(min-width:900px)').addEventListener('change', () => mostra(scheda));

  /* ---------- file finito ---------- */
  async function prodotto(b, avanza) {
    await pronto(b); const m = finale(b), c = await copertina(b), k = b.core;
    if (k.kind === 'fumetto') return rifatto(b) ? Fumetti.salva(k, { meta: m, cop: c, pdfCop: b.opts.pdfCop, leggere: b.opts.leggere }, avanza) : b.blob;
    const uguale = Object.keys(k.meta).every(x => (m[x] || '') === (k.meta[x] || ''));
    if (k.kind === 'pdf') return k.blocco || (!c && uguale) ? b.blob : M.salvaPdf(k, { meta: m, cop: c, pdfCop: b.opts.pdfCop });
    await b.pEsame; if (b.opts.leggere && !k.leggere) await M.alleggerisci(k);
    const serve = c || !uguale || !k.mimetypeOk || k.senzaContainer || k.opfRiparato || k.riunire || (b.opts.ripara && (k.esame.rotti.size || k.esame.persi.length)) || (b.opts.leggere && k.leggere.size);
    return serve ? M.salvaEpub(k, { meta: m, cop: c, ripara: b.opts.ripara, leggere: b.opts.leggere }) : b.blob;
  }
  function barra() {
    const b = cur; if (!b?.core) return;
    const n = nomeFile(b), e = n.match(Regole.EST)?.[0] || '', s = $('esito');
    $('est').textContent = e; if (document.activeElement !== $('nomefile')) $('nomefile').value = e ? n.slice(0, -e.length) : n;
    $('b-nome').textContent = b.kind === 'fumetto' ? 'Da serie e titolo' : 'Da titolo e autore'; $('b-nome').hidden = $('nomefile').value === daScheda(b) || b.fname == null && !!b.drive && !!nomeAuto(b);
    $('b-invia').textContent = b.drive ? 'Salva su Drive' : 'Aggiungi a Drive'; $('b-togli').textContent = b.drive ? 'Annulla le modifiche e chiudi' : 'Togli questo libro dal banco'; $('b-versioni').hidden = $('b-cestino').hidden = !b.drive; $('b-togli').hidden = !!b.drive && !b.mod; Officina.suBarra?.(b);
    s.replaceChildren(b.drive ? (b.mod ? 'Modifiche da salvare.' : b.salvato ? 'Salvato su Drive.' : '') : b.esempio ? '' : 'Non ancora su Drive.');
  }
  $('nomefile').oninput = e => { cur.fname = e.target.value.trim() || null; cambiato(cur); };
  $('nomefile').onblur = () => { barra(); if (cur) controlli(); };
  const nomina = n => { cur.fname = n; cambiato(cur); barra(); controlli(); scaffale(); };
  $('b-nome').onclick = () => nomina(daScheda(cur));

  async function scarica(b) {
    const nome = nomeFile(b), f = await prodotto(b, p => { $('esito').textContent = `Preparo le pagine… ${Math.round(p * 100)}%`; });
    /* Sull'iPhone il file passa dal foglio Condividi, che vuole un tocco fresco: da qui la domanda. */
    const x = new File([f], nome, { type: Drive.tipoDi(nome) });
    if (iOS && navigator.canShare?.({ files: [x] })) {
      if (await chiedi('Il file è pronto', `${nome}\n${peso(f.size)}`, [['Annulla', ''], ['Salva o condividi', 'si', 1]]) !== 'si') return false;
      try { await navigator.share({ files: [x] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
    }
    const u = URL.createObjectURL(f), a = el('a', { href: u, download: nome }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); return true;
  }
  const occupato = async (t, f) => { const bt = ['b-scarica', 'b-invia', 'b-tutti'].map($); bt.forEach(x => x.disabled = true); $('esito').textContent = t; try { return await f(); } catch (e) { avviso(spiega(e)); } finally { bt.forEach(x => x.disabled = false); barra(); } };
  $('b-scarica').onclick = () => occupato('Preparo il file…', () => scarica(cur));

  /* ---------- trascina, incolla ---------- */
  $('f-libri').onchange = e => { aggiungi([...e.target.files]); e.target.value = ''; };
  const eImmagine = f => /^image\//.test(f.type);
  let dentro = 0;
  addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files')) { dentro++; $('rilascia').hidden = false; } });
  addEventListener('dragleave', () => { if (--dentro <= 0) { dentro = 0; $('rilascia').hidden = true; } });
  addEventListener('dragover', e => e.preventDefault());
  /* Trascinando una cartella si prendono i libri e i fumetti che contiene, anche nelle sottocartelle. */
  function daCartelle(dt) {
    const v = [...dt.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean); if (!v.some(x => x.isDirectory)) return null;
    const file = (x, cartella) => new Promise((ok, no) => x.file(f => { f.cartella = cartella; ok([f]); }, no)), pezzo = l => new Promise((ok, no) => l.readEntries(ok, no));
    const entra = async (x, da) => { if (x.isFile) return !da || Regole.EST.test(x.name) ? file(x, da) : []; const l = x.createReader(), r = []; for (let p; (p = await pezzo(l)).length;) for (const y of p) r.push(...await entra(y, x.name)); return r; };
    return Promise.all(v.map(x => entra(x, ''))).then(l => l.flat().sort((a, b) => a.name.localeCompare(b.name, 'it', { numeric: true })));
  }
  addEventListener('drop', async e => { e.preventDefault(); dentro = 0; $('rilascia').hidden = true; const c = daCartelle(e.dataTransfer); if (c) { try { const l = await c; if (l.length) aggiungi(l); else avviso('In questa cartella non ci sono EPUB, PDF, CBR o CBZ.'); } catch (x) { avviso(spiega(x)); } return; } const f = [...e.dataTransfer.files], im = f.filter(eImmagine), l = f.filter(x => !eImmagine(x)); if (im.length && !l.length) { if (!inBanco()) return; mostra('copertina'); daFile(im[0]); } else aggiungi(l); });
  addEventListener('paste', e => { const f = [...e.clipboardData.files].find(eImmagine); if (f && inBanco()) { e.preventDefault(); mostra('copertina'); daFile(f); } });

  /* ---------- libro di esempio: l'inizio di Pinocchio, di pubblico dominio ---------- */
  async function esempio() {
    const gia = libri.find(b => b.esempio); if (gia) return scegli(gia);
    const Z = await M.lib('zip'), z = new Z(), cap = (t, s, p, rotto) => `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${t}</title><link rel="stylesheet" type="text/css" href="s.css"/></head><body><h2>${t}</h2><p class="s">${s}</p>${rotto ? '<br>' : ''}${p.map(x => `<p>${x}</p>`).join('\n')}</body></html>`;
    z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
    z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="O/c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
    z.file('O/s.css', 'p{margin:0;text-indent:1.2em;text-align:justify}h2{text-align:center;margin:1.6em 0 .6em}.s{text-indent:0;text-align:center;font-style:italic;margin:0 0 1.6em}');
    z.file('O/1.xhtml', cap('Capitolo I', 'Come andò che maestro Ciliegia, falegname, trovò un pezzo di legno, che piangeva e rideva come un bambino.', ['C’era una volta…', '— Un re! — diranno subito i miei piccoli lettori.', 'No, ragazzi, avete sbagliato. C’era una volta un pezzo di legno.', 'Non era un legno di lusso, ma un semplice pezzo da catasta, di quelli che d’inverno si mettono nelle stufe e nei caminetti per accendere il fuoco e per riscaldare le stanze.', 'Non so come andasse, ma il fatto gli è che un bel giorno questo pezzo di legno capitò nella bottega di un vecchio falegname, il quale aveva nome mastr’Antonio, se non che tutti lo chiamavano maestro Ciliegia, per via della punta del suo naso, che era sempre lustra e paonazza, come una ciliegia matura.', 'Appena maestro Ciliegia ebbe visto quel pezzo di legno, si rallegrò tutto; e dandosi una fregatina di mani per la contentezza, borbottò a mezza voce:', '— Questo legno è capitato a tempo; voglio servirmene per fare una gamba di tavolino.', 'Detto fatto, prese subito l’ascia arrotata per cominciare a levargli la scorza e a digrossarlo; ma quando fu lì per lasciare andare la prima asciata, rimase col braccio sospeso in aria, perché sentì una vocina sottile sottile, che disse raccomandandosi:', '— Non mi picchiar tanto forte!'], true));
    z.file('O/2.xhtml', cap('Capitolo II', 'Maestro Ciliegia regala il pezzo di legno al suo amico Geppetto, il quale lo prende per fabbricarsi un burattino maraviglioso.', ['In quel punto fu bussato alla porta.', '— Passate pure, — disse il falegname, senza aver la forza di rizzarsi in piedi.', 'Allora entrò in bottega un vecchietto tutto arzillo, il quale aveva nome Geppetto; ma i ragazzi del vicinato, quando lo volevano far montare su tutte le furie, lo chiamavano col soprannome di Polendina, a motivo della sua parrucca gialla, che somigliava moltissimo alla polendina di granturco.']));
    z.file('O/t.ncx', '<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head/><docTitle><text>p</text></docTitle><navMap><navPoint id="a" playOrder="1"><navLabel><text>Capitolo I</text></navLabel><content src="1.xhtml"/></navPoint><navPoint id="b" playOrder="2"><navLabel><text>Capitolo II</text></navLabel><content src="2.xhtml"/></navPoint></navMap></ncx>');
    z.file('O/c.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="u"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf"><dc:identifier id="u">urn:uuid:5a0c9b9e-3f0e-4a53-9b7c-1f2d8a6b4c11</dc:identifier><dc:title>PINOCCHIO_def_v2</dc:title><dc:creator opf:role="aut">Unknown</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="n" href="t.ncx" media-type="application/x-dtbncx+xml"/><item id="s" href="s.css" media-type="text/css"/><item id="a" href="1.xhtml" media-type="application/xhtml+xml"/><item id="b" href="2.xhtml" media-type="application/xhtml+xml"/></manifest><spine toc="n"><itemref idref="a"/><itemref idref="b"/></spine></package>');
    const b = nuovo(await z.generateAsync({ type: 'blob' }), 'PINOCCHIO_def_v2.epub'); b.esempio = true;
    await pronto(b); Object.assign(b.meta, { title: 'Le avventure di Pinocchio', author: 'Carlo Collodi', sort: 'Collodi, Carlo', lang: 'it', date: '1883', tags: 'Ragazzi; Classici' }); Object.assign(b.cop, { tipo: 'crea', stile: 'campo', colore: 'rosso' });
    libri.push(b); await copertina(b); await scegli(b);
  }

  /* ---------- ciò che serve alla Libreria ---------- */
  history.replaceState({ v: 'libreria' }, '');
  self.Officina = {
    M, $, el, mem, peso, num, iOS, DB, L, avviso, chiedi, spiega, passo, nuovo, pronto, copertina, salva, scegli, togli, daSalvare, aggiungi, esempio, prodotto, finale, nomeFile, nomeMio, titoloDi, rifatto, pagineDi, mostra, misura, occupato, scaffale, barra, vai, inBanco, VIETATI,
    get cur() { return cur; }, get libri() { return libri; }, set suVista(f) { suVista = f; }, set nomeAuto(f) { nomeAuto = f; }, set suFumetti(f) { suFumetti = f; },
    async riprendi() { mostra('anteprima'); modi(); telaio(); libri = (await DB.tutti() || []).sort((a, b) => a.quando - b.quando); },
  };
}
