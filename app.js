/* Interfaccia dell'Officina ebook. Ogni testo che arriva da un libro o da Drive entra con textContent. */
{
  const M = Motore, $ = i => document.getElementById(i);
  const el = (t, p = {}, ...f) => { const e = document.createElement(t); for (const k in p) k === 'aria' ? Object.entries(p.aria).forEach(([a, v]) => e.setAttribute('aria-' + a, v)) : e[k] = p[k]; e.append(...f.filter(x => x != null)); return e; };
  const mem = { get(k) { try { return JSON.parse(localStorage.getItem('officina-' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('officina-' + k, JSON.stringify(v)); } catch {} } };
  const peso = n => n < 1e6 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' MB';
  const LIMITE = 22 * 1048576;

  /* ---------- archivio nel browser ---------- */
  const DB = (() => {
    const apri = new Promise((ok, no) => { try { const r = indexedDB.open('officina-ebook', 1); r.onupgradeneeded = () => r.result.createObjectStore('libri', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); } catch (e) { no(e); } });
    apri.catch(() => {});
    const fai = async (modo, f) => { try { const d = await apri; return await new Promise((ok, no) => { const r = f(d.transaction('libri', modo).objectStore('libri')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); } catch { return null; } };
    return { tutti: () => fai('readonly', s => s.getAll()), metti: x => fai('readwrite', s => s.put(x)), via: id => fai('readwrite', s => s.delete(id)) };
  })();

  /* ---------- stato ---------- */
  let libri = [], cur = null, scheda = 'dettagli';
  const CAMPI = ['title', 'author', 'sort', 'series', 'num', 'lang', 'date', 'publisher', 'isbn', 'tags', 'desc'];
  const L = Object.assign({ modo: 'lib', modello: 'libra', fs: 15, bn: false }, mem.get('lettore'), { sez: 0, pag: 0, pagine: 1, giro: 0 });
  const KOBO = { libra: { w: 404, h: 538, tasti: 1, colore: 1 }, sage: { w: 461, h: 614, tasti: 1 }, elipsa: { w: 594, h: 792 }, clara: { w: 343, h: 463 } };

  let tAvviso;
  function avviso(t, azione, fai) {
    const a = $('avviso'), b = a.lastElementChild;
    a.firstElementChild.textContent = t; b.hidden = !azione; b.textContent = azione || ''; b.onclick = () => { a.hidden = true; fai(); };
    a.hidden = false; clearTimeout(tAvviso); tAvviso = setTimeout(() => a.hidden = true, azione ? 9000 : 6000);
  }
  const spiega = e => e instanceof M.Problema ? e.message : (console.error(e), 'Qualcosa non ha funzionato con questo file. Riprova, o ricaricalo.');
  function chiedi(titolo, testo, scelte) {
    return new Promise(ok => {
      const d = $('d-chiedi'); $('dc-t').textContent = titolo; $('dc-p').textContent = testo;
      $('dc-b').replaceChildren(...scelte.map(([t, v, f]) => el('button', { type: 'button', textContent: t, className: f ? 'forte' : '', onclick: () => { d.returnValue = v; d.close(v); } })));
      d.onclose = () => ok(d.returnValue || ''); d.returnValue = ''; d.showModal();
    });
  }

  /* ---------- libri: aggiunta, apertura, salvataggio ---------- */
  const nuovo = (blob, nome) => ({ id: crypto.randomUUID?.() || String(Math.random()), blob, nome, cop: { tipo: 'originale', fit: 'intera', pos: 50, stile: 'campo', colore: 'rosso' }, opts: { ripara: true, leggere: false, serie: false, pdfCop: 'inserisci' }, fname: null, inviato: null });

  function pronto(b) {
    return b.pronto ??= (async () => {
      const c = b.core = await M.apri(b.blob, b.nome);
      b.kind = c.kind;
      b.meta ??= { ...c.meta };
      if (c.kind === 'epub') {
        const p = c.cop.path;
        b.orig = p ? await misura(new Blob([await c.zip.files[p].async('uint8array')], { type: c.cop.type })).catch(() => null) : null;
        b.pEsame = M.esamina(c, f => { b.avanza = f; if (b === cur) controlli(); }).then(() => { b.avanza = null; if (b === cur) { controlli(); if (L.modo === 'pag') sezione(); } });
        b.pEsame.catch(e => console.error(e));
      } else {
        const t = await M.paginaPdf(c, 1, 900, 1200);
        b.orig = { blob: await M.inBlob(t), w: t.width, h: t.height }; b.orig.url = URL.createObjectURL(b.orig.blob);
      }
      return b;
    })().catch(e => { b.pronto = null; throw e; });
  }

  async function aggiungi(files) {
    const lista = [...files]; if (!lista.length) return;
    let primo = null; const errori = [];
    for (const f of lista) {
      $('esito').textContent = `Apro ${f.name}…`;
      const b = nuovo(f, f.name);
      try { await pronto(b); await copertina(b); libri.push(b); primo ??= b; salva(b, 1); } catch (e) { errori.push(`${f.name}: ${spiega(e)}`); }
    }
    $('esito').textContent = '';
    if (primo) { libri = libri.filter(b => !b.esempio || (DB.via(b.id), false)); await scegli(primo); }
    if (errori.length) await chiedi(errori.length > 1 ? `${errori.length} file non caricati` : 'File non caricato', errori.join('\n\n'), [['Ho capito', 'ok', 1]]);
  }

  const tSalva = new Map();
  function salva(b, subito) {
    clearTimeout(tSalva.get(b.id));
    tSalva.set(b.id, setTimeout(() => {
      const { id, blob, nome, kind, meta, opts, fname, inviato, esempio, mini } = b;
      DB.metti({ id, blob, nome, kind, meta, opts, fname, inviato, esempio, mini, cop: { ...b.cop }, quando: b.quando ??= Date.now() });
    }, subito ? 0 : 500));
  }
  const cambiato = b => { if (b.inviato) b.inviato.vecchio = true; salva(b); };

  async function scegli(b) {
    cur = b; mem.set('cur', b.id); L.sez = L.pag = 0; L.giro++;
    scaffale(); $('attesa').hidden = false;
    try { await pronto(b); } catch (e) { avviso(spiega(e)); return; }
    if (cur !== b) return;
    for (const e of document.querySelectorAll('.epub')) e.hidden = b.kind !== 'epub';
    $('est').textContent = '.' + b.kind;
    modulo(); await copertina(b); if (cur !== b) return;
    schedaCopertina(); controlli(); barra(); scaffale();
    if (L.modo === 'pag') sezione(); else libreria();
  }

  function scaffale() {
    $('libri').replaceChildren(...libri.map(b => {
      const u = b.vista?.url || b.orig?.url || b.miniUrl || (b.mini && (b.miniUrl = URL.createObjectURL(b.mini)));
      const stato = b.inviato ? (b.inviato.vecchio ? 'Modificato dopo l’invio' : 'Su Drive') : b.esempio ? 'Libro di esempio' : (b.meta?.author || 'Autore mancante');
      return el('button', { type: 'button', className: 'libro', onclick: () => b !== cur && scegli(b), aria: { current: b === cur } },
        u ? el('img', { src: u, alt: '' }) : el('span', { className: 'vuota' }), el('span', {}, el('b', { textContent: b.meta?.title || b.nome }), el('small', { textContent: stato })));
    }));
    $('b-tutti').hidden = libri.filter(b => !b.inviato || b.inviato.vecchio).length < 2;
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
    CAMPI.forEach(segna);
  }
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
    if (k === 'author' && b.kind === 'epub' && (!b.meta.sort || b.meta.sort === M.elenco(prima).map(M.ordina).join('; ') || b.meta.sort === b.core.meta.sort)) {
      b.meta.sort = v === b.core.meta.author ? b.core.meta.sort : M.elenco(v).map(M.ordina).join('; '); $('m-sort').value = b.meta.sort; segna('sort');
    }
    segna(k); dopo();
  }
  function dopo() {
    const b = cur; cambiato(b); barra(); scaffale(); controlli(); if (L.modo === 'lib') libreria();
    $('a-cerca').href = 'https://www.google.com/search?udm=2&q=' + encodeURIComponent([b.meta.title, b.meta.author, 'copertina libro'].filter(Boolean).join(' '));
    if (b.cop.tipo === 'crea') { clearTimeout(tCop); tCop = setTimeout(() => cambiaCop({}), 350); }
  }
  for (const k of CAMPI) $('m-' + k).addEventListener('input', e => imposta(k, e.target.value, true));
  $('p-dettagli').addEventListener('submit', e => e.preventDefault());
  $('o-serie').onchange = e => { cur.opts.serie = e.target.checked; dopo(); };

  const frase = s => { const t = s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim(), b = t === t.toUpperCase() || t === t.toLowerCase() ? t.toLowerCase() : t; return b.replace(/^[^\p{L}]*\p{L}/u, x => x.toUpperCase()).replace(/([.!?:]\s+)(\p{L})/gu, (_, a, c) => a + c.toUpperCase()); };
  const nomi = s => frase(s).split(' ').map((p, i) => i && /^(de|di|da|del|della|von|van|la|le|e)$/i.test(p) ? p.toLowerCase() : p.replace(/(^|['’.-])(\p{L})/gu, (_, a, c) => a + c.toUpperCase())).join(' ');
  $('q-maiusc').onclick = () => { imposta('title', frase(cur.meta.title)); imposta('author', M.elenco(cur.meta.author).map(nomi).join('; ')); };
  $('q-scambia').onclick = () => { const { title: t, author: a } = cur.meta; imposta('title', a); imposta('author', t); };
  $('q-nome').onclick = () => {
    let n = cur.nome.replace(/(\.kepub)?\.(epub|pdf)$/i, '').replace(/_/g, ' ').replace(/(\s*[\[(][^\])]*[\])])+\s*$/, '').replace(/\s+/g, ' ').trim();
    const p = n.split(/\s+[-–—]\s+/);
    if (p.length > 1) { imposta('author', p.pop()); imposta('title', p.join(' - ')); avviso('Se titolo e autore sono invertiti, premi «Scambia titolo e autore».'); }
    else { imposta('title', n); avviso('Dal nome del file ho ricavato solo il titolo.'); }
  };

  const finale = b => {
    const m = {}; for (const k in b.meta) m[k] = k === 'desc' ? (b.meta[k] || '').trim() : M.pulisci(b.meta[k]);
    if (b.kind === 'epub' && b.opts.serie && m.series) m.title = `${m.title} (${m.series}${m.num ? ' ' + m.num : ''})`;
    return m;
  };
  const nomeSicuro = s => s.replace(/\s*[:|]\s*/g, ' - ').replace(/["?<>*\\/\x00-\x1f]/g, '').replace(/\s+/g, ' ').replace(/^[\s.-]+|[\s.-]+$/g, '').slice(0, 150);
  const nomeFile = b => (nomeSicuro(b.fname ?? [finale(b).title, M.elenco(b.meta.author)[0]].filter(Boolean).join(' - ')) || 'Libro') + '.' + b.kind;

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
    const T = m.title || 'Senza titolo', A = M.elenco(m.author).join(', '), S = m.series ? m.series + (m.num ? ', ' + m.num : '') : '', F = '700 $px Literata, Georgia, serif', U = '600 $px "Hanken Grotesk", sans-serif';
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
  /* null = la copertina resta quella del file */
  async function copertina(b) {
    const c = b.cop, m = b.meta, chiave = JSON.stringify([c.tipo, c.fit, c.pos, c.n, c.tipo === 'crea' && [c.stile, c.colore, m.title, m.author, m.series, m.num]]);
    if (b.copChiave === chiave) return b.vista;
    let t = null;
    if (c.tipo === 'crea') t = await disegna(c.stile, c.colore, m);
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
    $('r-pdf').hidden = b.kind !== 'pdf'; $('pc-i').checked = b.opts.pdfCop === 'inserisci'; $('pc-s').checked = !$('pc-i').checked;
    for (const x of $('colori').children) x.setAttribute('aria-pressed', c.tipo === 'crea' && x.dataset.v === c.colore);
    const m = { ...b.meta };
    $('stili').replaceChildren(...await Promise.all(Object.keys(STILI).map(async s => el('button', { type: 'button', disabled: bl, title: STILI[s], onclick: () => cambiaCop({ tipo: 'crea', stile: s }), aria: { label: 'Copertina ' + STILI[s], pressed: c.tipo === 'crea' && c.stile === s } }, await disegna(s, c.colore, m, .22)))));
    if (cur !== b || leggera && $('interne').dataset.id === b.id) { segnaInterne(); return; }
    const giro = ++giroCop, vecchio = () => giro !== giroCop, q = $('interne'); q.dataset.id = b.id; q.replaceChildren();
    $('h-interne').textContent = b.kind === 'pdf' ? 'Pagine del PDF' : 'Immagini nel libro';
    $('altra').hidden = b.kind !== 'pdf' || b.core.pagine <= 12; $('n-pag').max = b.core.pagine || 1;
    const metti = (id, nodo, nome, prendi) => { if (vecchio()) return; const x = el('button', { type: 'button', disabled: bl, onclick: async () => cambiaCop({ tipo: 'libro', blob: await prendi(), n: id }), aria: { label: nome } }, nodo); x.dataset.n = id; q.append(x); segnaInterne(); };
    if (b.kind === 'pdf') for (let i = 1; i <= Math.min(12, b.core.pagine) && !vecchio(); i++) { const t = await M.paginaPdf(b.core, i, 180, 240); metti('p' + i, t, 'Pagina ' + i, () => paginaCop(b, i)); }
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
  const segnaInterne = () => { for (const x of $('interne').querySelectorAll('button')) x.setAttribute('aria-pressed', cur.cop.tipo === 'libro' && cur.cop.n === x.dataset.n); };
  const paginaCop = async (b, n) => M.inBlob(await M.paginaPdf(b.core, n, 1440, 1920), 'image/jpeg', .92);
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
  const num = (n, u, p) => `${n} ${n === 1 ? u : p}`;
  function esami(b) {
    const m = b.meta, c = b.core, e = c.esame, r = [], di = (s, t, d, vai) => r.push({ s, t, d, vai });
    if (!m.title) di('err', 'Manca il titolo', 'Sul Kobo comparirebbe il nome del file.', 'title');
    if (!m.author && !c.blocco) di('warn', 'Manca l’autore', 'Il libro non si troverà cercando per autore.', 'author');
    if (b.kind === 'epub' && !m.lang) di('warn', 'Manca la lingua', 'Serve per il dizionario e la sillabazione.', 'lang');
    if (m.date && !/^\d{4}(-\d\d(-\d\d)?)?$/.test(M.pulisci(m.date))) di('warn', 'Data di pubblicazione non standard', 'Scrivi solo l’anno (1983) oppure AAAA-MM-GG.', 'date');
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
    if (b.blob.size > LIMITE) di('warn', `File pesante: ${peso(b.blob.size)}`, b.kind === 'epub' ? 'L’invio diretto a Drive arriva a 22 MB. Prova a ridurre le immagini qui sotto.' : 'L’invio diretto a Drive arriva a 22 MB: usa «Scarica» e caricalo a mano.');
    const peso2 = { err: 0, warn: 1, fix: 2, ok: 3 }; return r.sort((x, y) => peso2[x.s] - peso2[y.s]);
  }
  function controlli() {
    const b = cur; if (!b?.core) return;
    const r = esami(b), n = r.filter(x => x.s === 'err' || (x.s === 'warn' && !/^Controllo i/.test(x.t))).length;
    $('n-avvisi').hidden = !n; $('n-avvisi').textContent = n;
    $('esiti').replaceChildren(...r.map(x => el('li', { className: x.s }, icona(x.s), el('div', {}, el('b', { textContent: x.t }), x.d ? el('small', { textContent: x.d }) : null),
      x.vai ? el('button', { type: 'button', textContent: x.vai.p ? 'Guarda' : 'Sistema', onclick: () => x.vai.p ? guarda(x.vai.p) : x.vai === 'copertina' ? mostra('copertina') : (mostra('dettagli'), $('m-' + x.vai).focus()) }) : null)));
    $('o-ripara').checked = b.opts.ripara; $('o-leggere').checked = b.opts.leggere;
  }
  $('o-ripara').onchange = e => { cur.opts.ripara = e.target.checked; cambiato(cur); controlli(); if (L.modo === 'pag') sezione(); };
  $('o-leggere').onchange = async e => {
    const b = cur, s = $('esito'); b.opts.leggere = e.target.checked; cambiato(b);
    if (b.opts.leggere && !b.core.leggere) { await M.alleggerisci(b.core, f => s.textContent = `Riduco le immagini… ${Math.round(f * 100)}%`); s.textContent = ''; }
    if (b.opts.leggere) { const n = b.core.leggere.size; if (!n) avviso('Le immagini sono già della misura giusta.'); else avviso(`${num(n, 'immagine ridotta', 'immagini ridotte')}. Nuovo peso: ${peso((await prodotto(b)).size)}, prima ${peso(b.blob.size)}.`); }
    if (b === cur && L.modo === 'pag') sezione();
  };
  $('b-togli').onclick = () => {
    const b = cur, i = libri.indexOf(b); libri.splice(i, 1); DB.via(b.id); scaffale();
    avviso(`«${b.meta?.title || b.nome}» tolto dal banco.`, 'Annulla', () => { libri.splice(i, 0, b); salva(b, 1); scegli(b); });
    if (libri.length) scegli(libri[Math.min(i, libri.length - 1)]); else esempio();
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
      if (b.kind === 'pdf') await pdf(b, giro, k); else await epub(b, giro, k, dove);
    } catch (e) { if (giro === L.giro) { ombra.replaceChildren(); avviso(spiega(e)); } }
    clearTimeout(t); if (giro === L.giro) $('attesa').hidden = true;
  }
  async function pdf(b, giro, k) {
    const c = await copertina(b), extra = c && b.opts.pdfCop === 'inserisci' ? 1 : 0, tot = b.core.pagine + extra;
    L.sez = Math.max(0, Math.min(L.sez, tot - 1)); L.pag = 0; L.pagine = 1; L.tot = tot;
    let n; if (c && L.sez === 0) { n = el('img', { src: c.url, alt: 'Copertina' }); await n.decode(); } else n = await M.paginaPdf(b.core, L.sez + 1 - extra, k.w * 2, k.h * 2);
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
    $('lib').replaceChildren(el('header', {}, el('span', { textContent: 'La mia libreria' }), el('span', { textContent: b.kind.toUpperCase() })),
      el('figure', {}, u ? el('img', { src: u, alt: 'Copertina' }) : el('div', { className: 'manca', textContent: 'Senza copertina: il Kobo mostrerà un riquadro vuoto' })),
      el('div', {}, el('h3', { textContent: m.title || nomeFile(b) }), el('p', { textContent: M.elenco(m.author).join(', ') || 'Autore sconosciuto' }), el('small', { textContent: [m.series && m.series + (m.num ? ' ' + m.num : ''), m.publisher, m.date.slice(0, 4), peso(b.blob.size)].filter(Boolean).join(' · ') })));
    $('dove').textContent = 'Come apparirà nella libreria'; $('attesa').hidden = true; $('capitolo').dataset.id = ''; $('capitolo').replaceChildren(new Option('Copertina e dettagli'));
  }
  function modi() {
    const lib = L.modo === 'lib'; $('lib').hidden = !lib; $('pag').hidden = lib;
    $('v-lib').setAttribute('aria-pressed', lib); $('v-pag').setAttribute('aria-pressed', !lib);
    $('corpo').hidden = lib || cur?.kind === 'pdf'; $('capitolo').disabled = lib; if (lib) L.giro++;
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
  $('capitolo').onchange = async e => { const i = +e.target.value; if (cur.kind === 'pdf') { L.sez = i; return sezione(); } const x = (await vista(cur)).voci[i]; L.sez = x.i; L.pag = 0; sezione({ ancora: x.hash }); };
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
  async function prodotto(b) {
    await pronto(b); const m = finale(b), c = await copertina(b), k = b.core, uguale = Object.keys(k.meta).every(x => (m[x] || '') === (k.meta[x] || ''));
    if (k.kind === 'pdf') return k.blocco || (!c && uguale) ? b.blob : M.salvaPdf(k, { meta: m, cop: c, pdfCop: b.opts.pdfCop });
    await b.pEsame; if (b.opts.leggere && !k.leggere) await M.alleggerisci(k);
    const serve = c || !uguale || !k.mimetypeOk || k.senzaContainer || k.opfRiparato || (b.opts.ripara && (k.esame.rotti.size || k.esame.persi.length)) || (b.opts.leggere && k.leggere.size);
    return serve ? M.salvaEpub(k, { meta: m, cop: c, ripara: b.opts.ripara, leggere: b.opts.leggere }) : b.blob;
  }
  function barra() {
    const b = cur; if (document.activeElement !== $('nomefile')) $('nomefile').value = nomeFile(b).replace(/\.\w+$/, '');
    const s = $('esito'); s.replaceChildren();
    if (b.inviato && !b.inviato.vecchio) s.append('Su Drive alle ' + b.inviato.ora + '. ', /^https:/.test(b.inviato.url) ? el('a', { href: b.inviato.url, target: '_blank', rel: 'noopener', textContent: 'Apri' }) : '');
    else if (b.inviato) s.textContent = 'Modificato dopo l’ultimo invio.';
  }
  $('nomefile').oninput = e => { cur.fname = e.target.value.trim() || null; cambiato(cur); };
  $('nomefile').onblur = barra;

  async function scarica(b, pronta) {
    const nome = nomeFile(b), f = pronta || await prodotto(b);
    if (!self.claude?.use) { const u = URL.createObjectURL(f), a = el('a', { href: u, download: nome }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); return true; }
    const d = await claude.use('downloads'); if (!d) { avviso('Qui non posso salvare file: apri la pagina da un computer.'); return false; }
    try { await d.save({ filename: nome, data: f }); return true; }
    catch (e) { if (e.code !== 'declined') avviso(e.code === 'rate_limited' ? 'C’è già una richiesta di salvataggio aperta: chiudila e riprova.' : e.code === 'too_large' ? 'Il file è troppo grande per essere salvato da qui.' : 'Non sono riuscito a salvare il file. Riprova.'); return false; }
  }
  const occupato = async (t, f) => { const bt = ['b-scarica', 'b-invia', 'b-tutti'].map($); bt.forEach(x => x.disabled = true); $('esito').textContent = t; try { return await f(); } catch (e) { avviso(spiega(e)); } finally { bt.forEach(x => x.disabled = false); barra(); } };
  $('b-scarica').onclick = () => occupato('Preparo il file…', () => scarica(cur));

  /* ---------- Google Drive ---------- */
  const SRV = 'Google Drive', D = { cartella: mem.get('cartella'), file: false, dopo: null };
  const pronta = (async () => {
    if (!self.claude?.use) return D.locale = true;
    D.mcp = await claude.use('mcp'); if (!D.mcp) return D.assente = true;
    try { const l = await D.mcp.listTools(); D.file = !!l.fileArgs; D.collegato = l.servers.some(s => s.server === SRV); } catch {}
  })().catch(() => { D.assente = true; }).finally(statoDrive);
  function statoDrive() {
    $('b-drive').classList.toggle('si', !!D.cartella && !D.locale);
    $('drive-stato').textContent = D.cartella && !D.locale ? D.cartella.nome : matchMedia('(max-width:560px)').matches ? 'Collega Drive' : 'Collega Google Drive';
  }
  const testoErrore = e => ({
    needs_reauth: 'Il collegamento con Google Drive è scaduto: ricollegalo in claude.ai, Impostazioni, Connettori.',
    server_not_connected: 'Google Drive non è collegato: aggiungilo in claude.ai, Impostazioni, Connettori.',
    selection_required: 'Hai più di un Google Drive collegato: scegli quale usare quando Claude lo chiede, poi riprova.',
    not_in_manifest: 'Non hai autorizzato questa pagina a usare Google Drive. Ricaricala e accetta la richiesta.',
    approval_required: 'Serve la tua approvazione: riprova e premi «Consenti» quando Claude lo chiede.',
    consent_required: 'Serve la tua approvazione: riprova e premi «Consenti» quando Claude lo chiede.',
    blocked_by_policy: 'Questa azione di Google Drive non è disponibile per il tuo account.',
    rate_limited: 'Troppe richieste a Google Drive: aspetta qualche secondo e riprova.',
    server_unavailable: 'Google Drive non risponde in questo momento. Riprova tra poco.',
  })[e?.code] || 'Google Drive ha rifiutato la richiesta' + (e?.message ? ': ' + String(e.message).slice(0, 180).replace(/\.?$/, '.') : '.');
  const q = s => "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  const dati = r => { const p = r?.payload ?? r?.structuredContent; return typeof p === 'string' ? (() => { try { return JSON.parse(p); } catch { return {}; } })() : p || {}; };
  /* Drive può dare una prima pagina vuota con un segnalibro: si prosegue fino in fondo. */
  async function trova(query, basta = 25) {
    const out = []; let t;
    for (let i = 0; i < 8; i++) { const p = dati(await D.mcp.callTool(SRV, 'search_files', { query, excludeContentSnippets: true, pageSize: 50, ...(t && { pageToken: t }) }, { cache: { refresh: true } })); out.push(...(p.files || [])); t = p.nextPageToken; if (!t || out.length >= basta) break; }
    return out;
  }
  const CART = "mimeType = 'application/vnd.google-apps.folder'";
  function usa(c) { D.cartella = c; mem.set('cartella', c); statoDrive(); $('dd-lista').replaceChildren(); $('dd-stato').textContent = `I libri andranno in «${c.nome}».` + (c.mano ? ' Claude non ha il permesso di scriverci: «Invia» scarica il libro e ti dà il link alla cartella, dove lo trascini.' : c.id === 'root' ? ' Il Kobo però legge solo «Rakuten Kobo»: dovrai spostarli lì.' : ''); if (D.dopo) { const f = D.dopo; D.dopo = null; $('d-drive').close(); f(); } }
  const scegliCartella = l => $('dd-lista').replaceChildren(...l.map(f => el('button', { type: 'button', onclick: () => usa({ id: f.id, nome: f.title, url: f.viewUrl }) }, el('span', { textContent: f.title }), el('i', { textContent: 'creata il ' + new Date(f.createdTime).toLocaleDateString('it-IT') }))));
  async function cerca(nome, esatto) {
    const s = $('dd-stato'), bt = $('d-drive').querySelectorAll('button'); s.textContent = 'Cerco su Google Drive…'; bt.forEach(b => b.disabled = true); $('dd-lista').replaceChildren();
    try {
      const l = (await trova(`${CART} and title ${esatto ? '=' : 'contains'} ${q(nome)}`)).filter(f => !f.trashed);
      if (l.length === 1 && esatto) usa({ id: l[0].id, nome: l[0].title, url: l[0].viewUrl });
      else if (l.length) { s.textContent = 'Quale cartella uso?'; scegliCartella(l.slice(0, 20)); }
      else { s.textContent = esatto ? 'Su questo Google Drive non c’è ancora la cartella «Rakuten Kobo». La crea il Kobo quando lo colleghi: segui i passi qui sotto.' : `Nessuna cartella con «${nome}» nel nome.`; if (esatto) $('dd-guida').open = true; }
    } catch (e) { s.textContent = testoErrore(e); }
    bt.forEach(b => b.disabled = false);
  }
  async function apriDrive(poi) {
    D.dopo = poi || null; await Promise.race([pronta, new Promise(r => setTimeout(r, 1500))]);
    const no = D.locale || D.assente;
    $('dd-stato').textContent = D.locale ? 'Questa è la copia sul computer: l’invio diretto funziona solo dalla pagina aperta in Claude. Qui usa «Scarica» e trascina il file nella cartella «Rakuten Kobo» di Google Drive.' : D.assente ? 'In questa vista i connettori non sono disponibili: apri la pagina su claude.ai con il tuo account.' : D.cartella ? `I libri vanno in «${D.cartella.nome}».` : 'Scegli dove mettere i libri. Il Kobo legge solo la cartella «Rakuten Kobo».';
    for (const i of ['dd-cerca', 'dd-radice', 'dd-altra']) $(i).hidden = no;
    $('dd-lista').replaceChildren(); if (!$('d-drive').open) $('d-drive').showModal();
  }
  $('b-drive').onclick = () => apriDrive();
  $('dd-cerca').onclick = () => cerca('Rakuten Kobo', true);
  $('dd-altra').onsubmit = e => { e.preventDefault(); const n = $('dd-nome').value.trim(); if (!n) return; const id = (n.match(/drive\.google\.com\/\S*folders\/([\w-]{10,})/) || [])[1];
    if (id) { $('dd-nome').value = ''; usa({ id, nome: 'Cartella del Kobo', url: 'https://drive.google.com/drive/folders/' + id, mano: true }); } else cerca(n); };
  $('dd-radice').onclick = () => usa({ id: 'root', nome: 'Il mio Drive', url: 'https://drive.google.com/drive/my-drive' });
  $('dd-chiudi').onclick = () => { D.dopo = null; $('d-drive').close(); };

  async function aMano(b, f, perche) {
    const u = /^https:\/\//.test(D.cartella?.url || '') ? D.cartella.url : 'https://drive.google.com/drive/my-drive';
    if (await chiedi('Caricalo a mano', perche + ' Scarica il file, poi trascinalo nella cartella di Drive.', [['Annulla', ''], ['Scarica il file', 'si', 1]]) && await scarica(b, f)) {
      $('dc-t').textContent = 'File scaricato'; $('dc-p').replaceChildren('Ora aprila e trascinaci il file: ', el('a', { href: u, target: '_blank', rel: 'noopener', textContent: 'cartella di Google Drive' }));
      $('dc-b').replaceChildren(el('button', { type: 'button', textContent: 'Fatto', onclick: () => $('d-chiedi').close() })); $('d-chiedi').onclose = null; $('d-chiedi').showModal();
    }
    return false;
  }
  const inB64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(f); });

  async function invia(b) {
    const di = t => { $('esito').textContent = t; };
    di('Preparo il file…'); const f = await prodotto(b), nome = nomeFile(b), c = D.cartella, tipo = b.kind === 'pdf' ? 'application/pdf' : 'application/epub+zip';
    if (c.mano) return aMano(b, f, 'Claude non può scrivere da solo in questa cartella.');
    if (f.size > LIMITE) return aMano(b, f, `«${nome}» pesa ${peso(f.size)} e l’invio diretto arriva a 22 MB.`);
    if (!D.file && f.size > 740000) return aMano(b, f, 'In questa vista l’invio diretto accetta solo file molto piccoli.');
    const cercaFile = () => trova(`parentId = ${q(c.id)} and title = ${q(nome)}`, 5);
    di('Controllo la cartella…');
    let gia; try { gia = await cercaFile(); } catch (e) { avviso(testoErrore(e)); return false; }
    if (gia.length && await chiedi('C’è già un file con questo nome', `In «${c.nome}» esiste già «${nome}». Se lo invii ancora ne avrai due copie: potrai eliminare la vecchia da Drive.`, [['Annulla', ''], ['Invia lo stesso', 'si', 1]]) !== 'si') return false;
    di(`Invio ${peso(f.size)} a Google Drive…`);
    const arg = async (n, t) => ({ title: nome, ...(c.id !== 'root' && { parentId: c.id }), contentMimeType: tipo, disableConversionToGoogleType: true, base64Content: D.file ? { $file: { data: f, name: n, type: t } } : await inB64(f) });
    const crea = async () => {
      try { return await D.mcp.callTool(SRV, 'create_file', await arg('libro.' + b.kind, tipo)); }
      catch (e) { /* Un EPUB è un archivio zip: se il tipo specifico non è ammesso in transito, la chiamata non è partita e si dichiara lo zip. */
        if (e?.code === 'bad_request' && D.file && b.kind === 'epub') return D.mcp.callTool(SRV, 'create_file', await arg('libro.zip', 'application/zip')); throw e; }
    };
    let r;
    try { const p = dati(await crea()); r = p.file || p; }
    catch (e) {
      /* Esito incerto: si guarda se il file è arrivato prima di dire che non c'è. */
      if (['server_unavailable', 'upstream_error', 'response_too_large'].includes(e?.code)) { di('Verifico se è arrivato…'); const ora = await cercaFile().catch(() => []); r = ora.find(x => !gia.some(y => y.id === x.id)); }
      if (!r) { console.error(e); if (e?.code === 'tool_error' || e?.code === 'bad_request') return aMano(b, f, testoErrore(e)); avviso(testoErrore(e)); return false; }
    }
    b.inviato = { ora: new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }), url: r.viewUrl || (r.id ? 'https://drive.google.com/file/d/' + r.id + '/view' : c.url) };
    salva(b, 1); scaffale(); return true;
  }
  async function avvia(lista) {
    await Promise.race([pronta, new Promise(r => setTimeout(r, 4000))]);
    if (D.locale) return occupato('Preparo il file…', async () => { for (const b of lista) await aMano(b, await prodotto(b), 'Dalla copia sul computer non posso scrivere su Drive.'); });
    if (D.assente || !D.mcp || !D.cartella) return apriDrive(D.assente ? null : () => avvia(lista));
    await occupato('Preparo il file…', async () => {
      let n = 0; for (const b of lista) if (await invia(b)) n++;
      if (n) avviso(`${num(n, 'libro inviato', 'libri inviati')} in «${D.cartella.nome}». Sul Kobo premi Sincronizza, poi apri Il mio Google Drive.`);
    });
  }
  $('b-invia').onclick = () => avvia([cur]);
  $('b-tutti').onclick = () => avvia(libri.filter(b => !b.inviato || b.inviato.vecchio));

  /* ---------- trascina, incolla ---------- */
  $('f-libri').onchange = e => { aggiungi([...e.target.files]); e.target.value = ''; };
  const eImmagine = f => /^image\//.test(f.type);
  let dentro = 0;
  addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files')) { dentro++; $('rilascia').hidden = false; } });
  addEventListener('dragleave', () => { if (--dentro <= 0) { dentro = 0; $('rilascia').hidden = true; } });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); dentro = 0; $('rilascia').hidden = true; const f = [...e.dataTransfer.files], im = f.filter(eImmagine), l = f.filter(x => !eImmagine(x)); if (im.length && !l.length) { mostra('copertina'); daFile(im[0]); } else aggiungi(l); });
  addEventListener('paste', e => { const f = [...e.clipboardData.files].find(eImmagine); if (f) { e.preventDefault(); mostra('copertina'); daFile(f); } });

  /* ---------- libro di esempio: l'inizio di Pinocchio, di pubblico dominio ---------- */
  async function esempio() {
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
    libri = [b]; await copertina(b); await scegli(b);
  }

  /* ---------- avvio ---------- */
  (async () => {
    document.documentElement.classList.toggle('in-claude', !!self.claude?.use); mostra('anteprima'); modi(); telaio(); statoDrive();
    const s = (await DB.tutti() || []).filter(b => !b.esempio).sort((a, b) => a.quando - b.quando);
    if (s.length) { libri = s; await scegli(s.find(b => b.id === mem.get('cur')) || s[0]); } else await esempio();
  })().catch(e => avviso(spiega(e)));
  self.Officina = { get cur() { return cur; }, get libri() { return libri; }, prodotto, L };
}
