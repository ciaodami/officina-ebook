/* Fumetti: archivi di immagini, CBR (RAR) e CBZ (ZIP). Li apre, ne mostra le pagine e li riscrive.
   Un CBR non si può riscrivere, perché creare RAR non è permesso: quando le pagine o i dati cambiano diventa un CBZ. */
const Fumetti = (() => {
  const M = Motore, { Problema } = M;

  /* ---------- RAR, letto da un Worker ---------- */
  const TESTI = {
    password: 'Questo fumetto è protetto da password: togli la password e riprova.',
    memoria: 'Questo fumetto è troppo grande per la memoria di questo dispositivo. Prova dal computer.',
    rotto: 'Il file è danneggiato: non riesco ad aprirlo.',
    volume: 'È solo un pezzo di un archivio diviso in più parti: uniscile prima in un file solo.',
  };
  let w = null, nr = 0, riposo; const attese = new Map();
  function chiudi(e) { w?.terminate(); w = null; for (const x of attese.values()) x.no(e); attese.clear(); }
  function lavora(cosa, dati, pezzo) {
    clearTimeout(riposo);
    if (!w) {
      w = new Worker('rar.js');
      w.onmessage = ({ data: d }) => {
        const x = attese.get(d.n); if (!x) return;
        if (d.blob) return x.pezzo?.(d.i, d.blob);
        attese.delete(d.n); if (d.guaio) { console.warn(d.testo); x.no(new Problema(TESTI[d.guaio] || TESTI.rotto)); } else x.ok(d.ok);
        /* La memoria presa per un archivio grande si libera solo chiudendo il Worker. */
        if (!attese.size) riposo = setTimeout(() => attese.size || chiudi(), 20000);
      };
      w.onerror = e => { e.preventDefault?.(); chiudi(new Problema('Non riesco ad avviare il lettore dei file CBR. Controlla la connessione e riprova.')); };
    }
    return new Promise((ok, no) => { const n = ++nr; attese.set(n, { ok, no, pezzo }); w.postMessage({ n, cosa, ...dati }); });
  }

  /* ---------- apertura ---------- */
  const TIPO = { jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp' };
  const estIm = n => (n.match(/\.(jpe?g|jpe|png|gif|webp|avif|bmp)$/i) || [])[1]?.toLowerCase();
  const nascosto = n => /(^|\/)(\.|__MACOSX\/)/.test(n);
  const naturale = new Intl.Collator('it', { numeric: true, sensitivity: 'base' }).compare;
  /* Prima le cartelle in ordine, poi i file dentro ciascuna. L'estensione non conta: «02.jpg» viene prima di «02 b.jpg». */
  const gambo = n => n.replace(/\.\w+$/, '');
  const ordina = (a, b) => { const x = a.nome.split('/'), y = b.nome.split('/'); for (let i = 0; i < Math.min(x.length, y.length) - 1; i++) { const c = naturale(x[i], y[i]); if (c) return c; } return x.length - y.length || naturale(gambo(a.nome), gambo(b.nome)) || (a.nome < b.nome ? -1 : 1); };
  const firma = async b => String.fromCharCode(...new Uint8Array(await b.slice(0, 265).arrayBuffer()));
  const eRar = s => s.startsWith('Rar!\x1a\x07');
  const nuovoRar = s => s[6] === '\x01';

  const intero = b => (da, a) => b.slice(da, a + 1).arrayBuffer().then(x => new Uint8Array(x));
  /* `nome` serve solo quando il file non dice la serie. `parte`: è arrivato soltanto l'inizio del file, da Drive. */
  async function apri(blob, nome, { parte } = {}) {
    const s = await firma(blob);
    if (eRar(s)) {
      const e = await lavora('elenco', { blob });
      if (e.volume) throw new Problema(TESTI.volume);
      if (e.tronco && !parte) throw new Problema(TESTI.rotto);
      const uno = async i => { let r; await lavora('estrai', { blob, quali: [i] }, (_, b) => { r = b; }); return r; };
      return forma({ blob, archivio: nuovoRar(s) ? 'rar5' : 'rar4', solido: e.solido, voci: e.voci.filter(v => !v.cartella), uno, tanti: (quali, f) => lavora('estrai', { blob, quali }, f) }, nome);
    }
    if (s.startsWith('PK')) return daZip(await M.zipDa(intero(blob), blob.size, async () => blob), nome, blob);
    if (s.startsWith('7z\xbc\xaf') || s.slice(257, 262) === 'ustar') throw new Problema('Questo fumetto è un archivio 7‑Zip o TAR, che il Kobo non legge. Convertilo in CBZ e riprova.');
    throw new Problema(TESTI.rotto);
  }
  function daZip(z, nome, blob) {
    const voci = Object.entries(z.files).filter(([, f]) => !f.dir).map(([nome, f], i) => ({ i, nome, dim: f.interi ?? 1, cripto: f.cripto, f }));
    const uno = async i => new Blob([await voci[i].f.async('uint8array')]);
    return forma({ blob, archivio: 'zip', solido: false, voci, uno, tanti: async (quali, f) => { for (const i of quali) await f(i, await uno(i)); } }, nome);
  }
  async function forma({ blob, archivio, solido, voci, uno, tanti }, nome) {
    const pag = voci.filter(v => estIm(v.nome) && !nascosto(v.nome) && v.dim !== 0).sort(ordina);
    if (!pag.length) throw new Problema('In questo file non ci sono pagine: non è un fumetto.');
    if (pag.some(v => v.cripto)) throw new Problema(TESTI.password);
    const tipo = (v, b) => new Blob([b], { type: TIPO[estIm(v.nome)] }), prese = new Map(); let tutte = null;
    /* In un archivio «solido» ogni pagina dipende da quelle prima: conviene estrarle tutte in una volta, man mano che arrivano. */
    function leggi(n) {
      const v = pag[n];
      if (solido && n) {
        if (!tutte) { tutte = pag.map(() => { let ok, no; const p = new Promise((a, b) => { ok = a; no = b; }); p.catch(() => {}); return { p, ok, no }; }); const dove = new Map(pag.map((v, i) => [v.i, i])); tanti(pag.map(v => v.i), (i, b) => { const k = dove.get(i); tutte[k].ok(tipo(pag[k], b)); }).catch(e => { tutte.forEach(x => x.no(e)); tutte = null; }); }
        return tutte[n].p;
      }
      if (!prese.has(n)) { const p = uno(v.i).then(b => tipo(v, b)); p.catch(() => prese.delete(n)); prese.set(n, p); if (prese.size > 8) prese.delete([...prese.keys()].find(k => k && k !== n)); }
      return prese.get(n);
    }
    /* Tutte le pagine, una sola passata sull'archivio. */
    async function ogni(f) { const dove = new Map(pag.map((v, i) => [v.i, i])); await tanti(pag.map(v => v.i), (i, b) => f(dove.get(i), tipo(pag[dove.get(i)], b))); }
    const x = voci.find(v => /(^|\/)comicinfo\.xml$/i.test(v.nome) && !v.cripto), testo = x ? await uno(x.i).then(b => b.text()).catch(() => '') : '';
    const c = { kind: 'fumetto', blob, archivio, solido, voci: pag, pagine: pag.length, fogli: { n: pag.length, stampa: true }, blocco: '', leggi, ogni, xml: testo };
    c.cartella = pag[0].nome.split('/').slice(-2, -1)[0] || ''; c.meta = metaDi(testo, nome, c.cartella);
    /* Molti lettori ordinano le pagine lettera per lettera: «10» verrebbe prima di «2». */
    const lettere = [...pag].sort((a, b) => a.nome < b.nome ? -1 : 1); c.disordine = lettere.some((v, i) => v !== pag[i]);
    c.strane = pag.filter(v => /^(webp|avif|bmp)$/.test(estIm(v.nome))).length;
    return c;
  }

  /* ---------- da Google Drive, senza scaricare tutto ---------- */
  /* Di un CBZ si legge l'indice, che sta in fondo. Un CBR l'indice non ce l'ha: si scarica quanto basta per la prima immagine. */
  async function daLontano(f, pezzo) {
    const primo = new Uint8Array(await pezzo(0, 65535)), s = String.fromCharCode(...primo.subarray(0, 8));
    if (s.startsWith('PK')) return daZip(await M.zipDa(pezzo, f.size, async () => { throw new Problema(TESTI.rotto); }), f.name, null);
    if (!eRar(s)) throw new Problema(TESTI.rotto);
    let pezzi = [primo], ho = primo.length;
    for (let giro = 0; giro < 8; giro++) {
      const blob = new Blob(pezzi), tutto = ho >= f.size, e = await lavora('elenco', { blob }).catch(x => { if (tutto || x.message !== TESTI.rotto) throw x; return { voci: [] }; });
      if (e.volume) throw new Problema(TESTI.volume);
      /* Dove finisce la prima immagine: la somma di quello che la precede, con un margine per le intestazioni. */
      const i = e.voci.findIndex(v => !v.cartella && estIm(v.nome) && !nascosto(v.nome)), fine = i < 0 ? ho + 262144 : e.voci.slice(0, i + 1).reduce((n, v) => n + v.dentro + 400, 4096);
      if (tutto || i >= 0 && ho >= Math.min(fine, f.size)) {
        const v = e.voci[i]; if (!v) throw new Problema('In questo file non ci sono pagine: non è un fumetto.'); if (v.cripto) throw new Problema(TESTI.password);
        let r; await lavora('estrai', { blob, quali: [v.i] }, (_, b) => { r = b; });
        const c = { meta: metaDi('', f.name, v.nome.split('/').slice(-2, -1)[0]), fogli: tutto ? { n: e.voci.filter(v => estIm(v.nome) && !nascosto(v.nome)).length, stampa: true } : null, leggi: async () => new Blob([r], { type: TIPO[estIm(v.nome)] }) };
        return c;
      }
      const a = Math.min(f.size, Math.max(fine, ho + 65536)); if (a > 5e7) break;
      pezzi.push(await pezzo(ho, a - 1)); ho = a;
    }
    throw new Problema(TESTI.rotto);
  }

  /* ---------- pagina come immagine pronta da mostrare ---------- */
  async function pagina(c, n, larg, alt) {
    const i = await immagine(await c.leggi(n - 1)), k = Math.min(larg / i.width, alt / i.height, 1), t = M.tela(i.width * k, i.height * k), g = t.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, t.width, t.height); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, t.width, t.height); i.close(); return t;
  }
  const immagine = b => createImageBitmap(b).catch(() => { throw new Problema('Questa pagina è danneggiata o in un formato che il browser non conosce.'); });

  /* ---------- ComicInfo.xml: i dati dentro il fumetto ---------- */
  const documento = t => { if (!t) return null; const d = new DOMParser().parseFromString(t.replace(/^\uFEFF/, ''), 'application/xml'); return d.getElementsByTagName('parsererror').length || d.documentElement.localName !== 'ComicInfo' ? null : d; };
  function metaDi(testo, nome, cartella) {
    const d = documento(testo), g = n => M.pulisci([...d?.documentElement.children || []].find(e => e.localName === n)?.textContent), n = Regole.leggiFumetto(nome || '', cartella);
    const due = x => x && /^\d+$/.test(x) ? x.padStart(2, '0') : '', a = g('Year'), mese = due(g('Month')), giorno = due(g('Day')), num = g('Number');
    const dentro = !!(g('Series') || g('Title')), pari = num && +num === +n.num;
    return {
      title: dentro ? g('Title') : n.title, author: g('Writer') || g('Penciller'), sort: '', series: dentro ? g('Series') : n.series, num: dentro ? pari ? n.num : num : n.num,
      publisher: g('Publisher'), date: a ? [a, mese, mese && giorno].filter(Boolean).join('-') : n.date, lang: g('LanguageISO'), isbn: '',
      tags: g('Genre').split(/\s*[,;]\s*/).filter(Boolean).join('; '), desc: g('Summary'),
    };
  }
  function scriviXml(c, m, pagine) {
    const d = documento(c.xml) || new DOMParser().parseFromString('<ComicInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"/>', 'application/xml'), r = d.documentElement;
    const metti = (n, v) => { let e = [...r.children].find(e => e.localName === n); if (!v) return e?.remove(); if (!e) { e = d.createElementNS(r.namespaceURI, n); r.append(e); } e.textContent = v; };
    const [anno, mese, giorno] = (m.date || '').split('-');
    metti('Title', m.title); metti('Series', m.series); metti('Number', (m.num || '').replace(/^0+(?=\d)/, '')); metti('Summary', m.desc);
    if (m.date !== c.meta.date || !documento(c.xml)) { metti('Year', /^\d{4}$/.test(anno) ? anno : ''); metti('Month', mese && String(+mese)); metti('Day', giorno && String(+giorno)); }
    if (m.author !== c.meta.author || !documento(c.xml)) metti('Writer', m.author);
    metti('Publisher', m.publisher); metti('Genre', M.elenco(m.tags).join(', ')); metti('LanguageISO', m.lang); metti('PageCount', String(pagine));
    /* L'elenco delle pagine dopo una modifica non corrisponderebbe più. */
    metti('Pages', '');
    return '<?xml version="1.0" encoding="utf-8"?>\n' + new XMLSerializer().serializeToString(r);
  }

  /* ---------- scrittura del CBZ ---------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1; t[i] = c >>> 0; } return t; })();
  const crc = u => { let c = ~0; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ c >>> 8; return ~c >>> 0; };
  /* Uno ZIP senza compressione: le immagini sono già compresse. I dati restano nei Blob, in memoria passa una pagina alla volta.
     La data è fissa: dallo stesso fumetto esce sempre lo stesso file, e non si rispedisce per niente. */
  async function zipDi(voci) {
    const pezzi = [], indice = []; let dove = 0;
    for (const { nome, blob } of voci) {
      const n = new TextEncoder().encode(nome), c = crc(new Uint8Array(await blob.arrayBuffer())), h = new Uint8Array(30 + n.length), v = new DataView(h.buffer), x = new Uint8Array(46 + n.length), y = new DataView(x.buffer);
      v.setUint32(0, 0x04034b50, true); y.setUint32(0, 0x02014b50, true); y.setUint16(4, 20, true);
      for (const [d, o] of [[v, 4], [y, 6]]) { d.setUint16(o, 20, true); d.setUint16(o + 2, 0x800, true); d.setUint16(o + 8, 0x21, true); d.setUint32(o + 10, c, true); d.setUint32(o + 14, blob.size, true); d.setUint32(o + 18, blob.size, true); d.setUint16(o + 22, n.length, true); }
      y.setUint32(42, dove, true); h.set(n, 30); x.set(n, 46);
      pezzi.push(h, blob); indice.push(x); dove += h.length + blob.size;
    }
    const lungo = indice.reduce((s, x) => s + x.length, 0), f = new Uint8Array(22), v = new DataView(f.buffer);
    if (dove + lungo > 0xfffffffe || voci.length > 65534) throw new Problema(TESTI.memoria);
    v.setUint32(0, 0x06054b50, true); v.setUint16(8, voci.length, true); v.setUint16(10, voci.length, true); v.setUint32(12, lungo, true); v.setUint32(16, dove, true);
    return new Blob([...pezzi, ...indice, f], { type: 'application/x-cbz' });
  }
  /* Una pagina alla misura dello schermo del Kobo. Le tavole doppie, più larghe che alte, si guardano ruotate: contano lato corto e lato lungo. */
  async function riduci(b, leggere) {
    const strana = !/jpeg|png|gif/.test(b.type); if (!leggere && !strana) return b; let i; try { i = await createImageBitmap(b); } catch { return b; }
    try {
      const k = leggere ? Math.min(1, 1440 / Math.min(i.width, i.height), 1920 / Math.max(i.width, i.height)) : 1; if (!strana && k === 1 && b.size < 5e5) return b;
      const t = M.tela(i.width * k, i.height * k), g = t.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, t.width, t.height); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, t.width, t.height);
      const n = await M.inBlob(t, 'image/jpeg', leggere ? .84 : .92); t.width = t.height = 0; return strana || n.size < b.size * .92 ? n : b;
    } finally { i.close(); }
  }
  /* Le pagine prendono nomi 001, 002…: così ogni lettore le mette nello stesso ordine. Quelle in formati poco diffusi diventano JPEG. */
  async function salva(c, { meta, cop, pdfCop, leggere }, avanza) {
    const pag = new Array(c.pagine); let n = 0, fila = Promise.resolve();
    await c.ogni((i, b) => (fila = fila.then(async () => { pag[i] = await riduci(b, leggere); avanza?.(++n / c.pagine); })));
    await fila;
    if (cop) { if (pdfCop === 'sostituisci') pag[0] = cop.blob; else pag.unshift(cop.blob); }
    const cifre = Math.max(3, String(pag.length).length), est = b => Object.keys(TIPO).find(k => TIPO[k] === b.type) || 'jpg';
    return zipDi([{ nome: 'ComicInfo.xml', blob: new Blob([scriviXml(c, meta, pag.length)]) }, ...pag.map((blob, i) => ({ nome: String(i + 1).padStart(cifre, '0') + '.' + est(blob), blob }))]);
  }

  return { apri, daLontano, pagina, salva };
})();
