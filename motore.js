/* Motore dell'Officina ebook: apre, controlla e riscrive EPUB e PDF. I fumetti li passa a fumetti.js.
   Non tocca l'interfaccia: riceve Blob e restituisce Blob. */
const Motore = (() => {
  const DC = 'http://purl.org/dc/elements/1.1/', OPF = 'http://www.idpf.org/2007/opf',
    XH = 'http://www.w3.org/1999/xhtml', XL = 'http://www.w3.org/1999/xlink', EP = 'http://www.idpf.org/2007/ops';

  class Problema extends Error {}
  const pausa = () => new Promise(r => setTimeout(r));

  /* ---------- librerie, caricate solo quando servono ---------- */
  const LIB = {
    zip: ['lib/jszip.min.js', () => self.JSZip],
    pdflib: ['lib/pdf-lib.min.js', () => self.PDFLib],
    pdfjs: ['lib/pdf.min.js', () => {
      self.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
      return self.pdfjsLib;
    }],
    purify: ['lib/purify.min.js', () => self.DOMPurify],
    qr: ['lib/qrcode.js', () => self.qrcode],
  };
  const caricate = {};
  function lib(n) {
    return caricate[n] ??= new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = LIB[n][0];
      s.onload = () => ok(LIB[n][1]());
      s.onerror = () => { delete caricate[n]; no(new Problema('Non riesco a caricare un componente dell’app. Controlla la connessione e riprova.')); };
      document.head.append(s);
    });
  }

  /* ---------- percorsi e testo ---------- */
  const dir = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '';
  const base = p => p.split('/').pop();
  function risolvi(da, href) {
    let h = String(href).split('#')[0].split('?')[0];
    if (!h) return da;
    if (/^[a-z][a-z0-9+.-]*:/i.test(h) || h.startsWith('//')) return null;
    try { h = decodeURIComponent(h); } catch {}
    const out = h.startsWith('/') ? [] : dir(da).split('/').filter(Boolean);
    for (const s of h.split('/')) if (s === '..') out.pop(); else if (s && s !== '.') out.push(s);
    return out.join('/');
  }
  function relativo(da, a) {
    const x = dir(da).split('/').filter(Boolean), y = a.split('/');
    let i = 0;
    while (i < x.length && i < y.length - 1 && x[i] === y[i]) i++;
    return [...x.slice(i).map(() => '..'), ...y.slice(i)].map(encodeURIComponent).join('/');
  }
  function decodifica(u) {
    let enc = 'utf-8';
    if (u[0] === 0xFE && u[1] === 0xFF) enc = 'utf-16be';
    else if (u[0] === 0xFF && u[1] === 0xFE) enc = 'utf-16le';
    else {
      const m = String.fromCharCode(...u.subarray(0, 160)).match(/<\?xml[^>]*encoding=["']([\w.:-]+)/i);
      if (m && !/^utf-?16/i.test(m[1])) enc = m[1].toLowerCase();
    }
    try { return { t: new TextDecoder(enc, { fatal: true }).decode(u), ok: /^utf-?(8|16)/.test(enc) }; }
    catch { return { t: new TextDecoder('windows-1252').decode(u), ok: false }; }
  }
  function xml(t, tipo = 'application/xml') {
    const d = new DOMParser().parseFromString(t, tipo);
    return d.getElementsByTagName('parsererror').length ? null : d;
  }
  function erroreXml(t) {
    const d = new DOMParser().parseFromString(t, 'application/xhtml+xml');
    const e = d.getElementsByTagName('parsererror')[0];
    if (!e) return '';
    const m = e.textContent.match(/error on line (\d+)[^:]*:\s*([^\n]+)/i);
    return m ? 'errore alla riga ' + m[1] : 'codice non valido';
  }
  const serializza = nodo => {
    const s = new XMLSerializer().serializeToString(nodo);
    return s.startsWith('<?xml') ? s : '<?xml version="1.0" encoding="UTF-8"?>\n' + s;
  };

  /* ---------- XHTML: lettura tollerante e riparazione ---------- */
  const VUOTI = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;
  const versoHtml = t => t
    .replace(/^\s*<\?xml[^>]*\?>/, '')
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/<([a-zA-Z][\w:-]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/>/g,
      (m, n, a) => VUOTI.test(n) ? m : `<${n}${a}></${n}>`);
  const docDa = t => xml(t, 'application/xhtml+xml') || new DOMParser().parseFromString(versoHtml(t), 'text/html');
  const DOCTYPE2 = '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">';
  const lungo = d => (d.querySelector('body')?.textContent || '').replace(/\s+/g, '').length;

  function ripara(testo, v3) {
    const d = new DOMParser().parseFromString(versoHtml(testo).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ''), 'text/html');
    const prima = lungo(d);
    const it = d.createNodeIterator(d, NodeFilter.SHOW_COMMENT);
    for (let c; (c = it.nextNode());) c.remove();
    for (const e of [...d.querySelectorAll('*')]) {
      if (e.localName.includes(':') || !/^[a-z][\w.-]*$/i.test(e.localName)) { e.replaceWith(...e.childNodes); continue; }
      for (const a of [...e.attributes]) {
        const n = a.name, p = n.includes(':') ? n.split(':')[0] : '';
        if (n === 'xmlns' || n.startsWith('xmlns:') || !/^[a-z_][\w.-]*(:[a-z_][\w.-]*)?$/i.test(n) || (p && !/^(epub|xml|xlink)$/.test(p))) e.removeAttributeNode(a);
        else if (!a.namespaceURI && p === 'epub') { e.removeAttributeNode(a); e.setAttributeNS(EP, n, a.value); }
        else if (!a.namespaceURI && p === 'xlink') { e.removeAttributeNode(a); e.setAttributeNS(XL, n, a.value); }
      }
    }
    const s = '<?xml version="1.0" encoding="UTF-8"?>\n' + (v3 ? '<!DOCTYPE html>' : DOCTYPE2) + '\n' + new XMLSerializer().serializeToString(d.documentElement);
    const r = xml(s, 'application/xhtml+xml');
    return r && lungo(r) >= prima * .98 ? s : null;
  }

  function immagini(doc, path) {
    return [...doc.querySelectorAll('img[src]')].map(e => [e, e.getAttribute('src')])
      .concat([...doc.getElementsByTagNameNS('*', 'image')].map(e => [e, e.getAttributeNS(XL, 'href') || e.getAttribute('xlink:href') || e.getAttribute('href')]))
      .filter(x => x[1]).map(([e, h]) => ({ e, h, path: risolvi(path, h) }));
  }

  /* ---------- EPUB: apertura ---------- */
  function struttura(opf, opfPath, ha) {
    const tutti = n => [...opf.getElementsByTagNameNS('*', n)];
    const manifest = tutti('item').map(el => {
      const p = risolvi(opfPath, el.getAttribute('href') || '');
      return {
        el, id: el.getAttribute('id'), type: (el.getAttribute('media-type') || '').toLowerCase(),
        props: (el.getAttribute('properties') || '').split(/\s+/).filter(Boolean), path: ha(p) || p, ok: !!ha(p),
      };
    });
    const perId = new Map(manifest.map(m => [m.id, m]));
    return {
      manifest,
      spine: tutti('itemref').map(el => ({ el, item: perId.get(el.getAttribute('idref')) })).filter(s => s.item),
      guide: tutti('reference').map(el => ({ el, type: el.getAttribute('type') || '', path: ha(risolvi(opfPath, el.getAttribute('href') || '')) })),
      ncx: perId.get(tutti('spine')[0]?.getAttribute('toc')) || manifest.find(m => /dtbncx/.test(m.type)),
      nav: manifest.find(m => m.props.includes('nav')),
    };
  }
  const eDoc = m => m && (/x?html/.test(m.type) || /\.x?html?$/i.test(m.path));
  const eImg = m => /^image\/(jpe?g|png|gif|webp|svg\+xml)/.test(m.type);

  const leggiDa = zip => async p => decodifica(await zip.files[p].async('uint8array'));

  async function indice(st, leggi) {
    const out = [];
    if (st.nav?.ok) {
      const d = docDa((await leggi(st.nav.path)).t), navs = [...d.getElementsByTagNameNS('*', 'nav')];
      const nav = navs.find(n => /\btoc\b/.test(n.getAttributeNS(EP, 'type') || n.getAttribute('epub:type') || '')) || navs[0];
      for (const a of nav?.querySelectorAll('a[href]') || []) {
        let l = -1; for (let e = a; e && e !== nav; e = e.parentElement) if (/^(ol|ul)$/i.test(e.localName)) l++;
        const h = a.getAttribute('href');
        out.push({ t: a.textContent.trim().replace(/\s+/g, ' '), path: risolvi(st.nav.path, h), hash: h.split('#')[1] || '', l: Math.max(l, 0) });
      }
    }
    if (!out.length && st.ncx?.ok) {
      const d = docDa((await leggi(st.ncx.path)).t);
      for (const n of d.getElementsByTagNameNS('*', 'navPoint')) {
        const c = [...n.children], h = c.find(e => e.localName === 'content')?.getAttribute('src');
        let l = 0; for (let e = n.parentElement; e; e = e.parentElement) if (e.localName === 'navPoint') l++;
        if (h) out.push({ t: (c.find(e => e.localName === 'navLabel')?.textContent || '').trim().replace(/\s+/g, ' '), path: risolvi(st.ncx.path, h), hash: h.split('#')[1] || '', l });
      }
    }
    return out;
  }

  async function apriEpub(blob) {
    const JSZip = await lib('zip');
    let zip;
    try { zip = await JSZip.loadAsync(blob); } catch { throw new Problema('Il file è danneggiato o non è un vero EPUB: non riesco ad aprirlo.'); }
    const b = await leggiScheda(zip);
    b.blob = blob;
    b.mimetypeOk = b.nomi[0] === 'mimetype' && (await b.leggi('mimetype')).t === 'application/epub+zip';
    b.toc = await indice(b.st, b.leggi).catch(() => []);
    b.fogli = await fogli(b).catch(() => null);
    b.cop = await trovaCopertina(b);
    return b;
  }

  /* Apre un archivio zip leggendo solo l'indice e i file richiesti: `leggi(da, a)` dà i byte, da Drive o dal disco.
     Restituisce un oggetto con la stessa forma di JSZip, quanto basta. `intero` serve per gli archivi che qui non si sanno leggere a pezzi. */
  async function zipDa(leggi, dim, intero) {
    const tutto = async () => (await lib('zip')).loadAsync(await intero()).catch(() => { throw new Problema('Il file è danneggiato: non riesco ad aprirlo.'); });
    if (!self.DecompressionStream) return tutto();
    const coda = await leggi(Math.max(0, dim - 66000), dim - 1), v = new DataView(coda.buffer, coda.byteOffset, coda.length), da = dim - coda.length;
    let e = coda.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Problema('Il file è danneggiato: non riesco ad aprirlo.');
    const lungo = v.getUint32(e + 12, true), inizio = v.getUint32(e + 16, true);
    if (inizio === 0xffffffff) return tutto();
    const ind = inizio >= da ? coda.subarray(inizio - da, inizio - da + lungo) : await leggi(inizio, inizio + lungo - 1), w = new DataView(ind.buffer, ind.byteOffset, ind.length), files = {};
    for (let i = 0; i + 46 <= ind.length && w.getUint32(i, true) === 0x02014b50;) {
      const n = w.getUint16(i + 28, true), x = w.getUint16(i + 30, true), c = w.getUint16(i + 32, true), nome = new TextDecoder().decode(ind.subarray(i + 46, i + 46 + n));
      const voce = { metodo: w.getUint16(i + 10, true), dentro: w.getUint32(i + 20, true), interi: w.getUint32(i + 24, true), da: w.getUint32(i + 42, true), n };
      files[nome] = { dir: nome.endsWith('/'), cripto: !!(w.getUint16(i + 8, true) & 1), compressi: voce.dentro, interi: voce.interi, async: () => estrai(voce) };
      i += 46 + n + x + c;
    }
    async function estrai(z) {
      /* L'intestazione locale può avere campi extra di lunghezza diversa: si prende un margine e, se non basta, si rilegge. */
      let u = await leggi(z.da, z.da + 30 + z.n + 256 + z.dentro); const d = new DataView(u.buffer, u.byteOffset, u.length), i = 30 + d.getUint16(26, true) + d.getUint16(28, true);
      if (i + z.dentro > u.length) u = await leggi(z.da, z.da + i + z.dentro);
      const dati = u.subarray(i, i + z.dentro);
      if (!z.metodo) return dati;
      if (z.metodo !== 8) throw new Problema('Questo archivio usa una compressione che non so leggere.');
      return new Uint8Array(await new Response(new Blob([dati]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    }
    return { files };
  }

  /* Solo scheda e copertina: basta alla Libreria, che legge gli archivi a distanza. */
  async function scheda(zip) { const b = await leggiScheda(zip); b.fogli = await fogli(b).catch(() => null); b.cop = await trovaCopertina(b, true); return b; }

  /* Quante pagine ha: quelle dell'edizione a stampa se il libro le riporta, altrimenti la stima che usano
     Adobe e i lettori con il suo motore: una pagina ogni 1024 byte compressi di testo. */
  async function fogli(b) {
    const { nav, ncx, spine } = b.st, max = l => l.length > 9 ? Math.max(0, ...l.filter(x => /^\d{1,4}$/.test(x)).map(Number)) : 0;
    const legge = async (x, f) => x?.ok ? max(f(docDa((await b.leggi(x.path)).t))) : 0;
    const n = await legge(nav, d => [...d.getElementsByTagNameNS('*', 'nav')].filter(e => /page-list/.test(e.getAttributeNS(EP, 'type') || e.getAttribute('epub:type') || '')).flatMap(e => [...e.querySelectorAll('a')].map(a => a.textContent.trim())))
      || await legge(ncx, d => [...d.getElementsByTagNameNS('*', 'pageTarget')].map(e => e.getAttribute('value') || e.textContent.trim()));
    /* Un capitolo salvato senza compressione conterebbe più del doppio. */
    const byte = f => { const c = f._data?.compressedSize ?? f.compressi, u = f._data?.uncompressedSize ?? f.interi; return c && c === u ? c * .4 : c || 0; };
    const stima = spine.reduce((s, { item: i }) => i.ok ? s + Math.ceil(byte(b.zip.files[i.path]) / 1024) : s, 0);
    /* Se l'elenco delle pagine è incompleto o segna altro, il numero è lontano dalla stima: allora vale la stima. */
    return n > 9 && n > stima * .4 && n < stima * 3 ? { n, stampa: true } : { n: stima, stampa: false };
  }

  async function leggiScheda(zip) {
    const nomi = Object.keys(zip.files).filter(n => !zip.files[n].dir);
    const min = new Map(nomi.map(n => [n.toLowerCase(), n]));
    const ha = p => p == null ? null : zip.files[p] && !zip.files[p].dir ? p : min.get(p.toLowerCase()) || null;
    const leggi = leggiDa(zip);
    const b = { kind: 'epub', zip, nomi, ha, leggi, note: [] };

    const enc = ha('META-INF/encryption.xml');
    if (enc) {
      const d = xml((await leggi(enc)).t), offuscati = new Set();
      for (const e of d?.getElementsByTagNameNS('*', 'EncryptedData') || []) {
        const alg = e.getElementsByTagNameNS('*', 'EncryptionMethod')[0]?.getAttribute('Algorithm') || '';
        if (/idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/.test(alg)) offuscati.add(e.getElementsByTagNameNS('*', 'CipherReference')[0]?.getAttribute('URI'));
        else b.drm = true;
      }
      b.offuscati = offuscati;
    }
    if (b.drm || ha('META-INF/rights.xml') || ha('META-INF/sinf.xml'))
      throw new Problema('Il libro è protetto da DRM: non si può modificare qui e il Kobo non lo legge da Google Drive. Va trasferito con Adobe Digital Editions.');

    const cont = ha('META-INF/container.xml');
    if (cont) b.opfPath = ha(xml((await leggi(cont)).t)?.getElementsByTagNameNS('*', 'rootfile')[0]?.getAttribute('full-path'));
    if (!b.opfPath) { b.opfPath = nomi.find(n => /\.opf$/i.test(n)); b.senzaContainer = true; }
    if (!b.opfPath) throw new Problema('Nel file manca la scheda del libro (OPF): non è un EPUB utilizzabile.');

    let t = (await leggi(b.opfPath)).t, d = xml(t);
    if (!d) {
      t = t.replace(/&(?!(#\d+|#x[\da-f]+|amp|lt|gt|quot|apos);)(\w+;)?/gi, (m, _, n) => {
        if (!n) return '&amp;';
        const x = new DOMParser().parseFromString('&' + n, 'text/html').body.textContent;
        return x === '&' + n ? '&amp;' + n : x;
      });
      d = xml(t); b.opfRiparato = true;
    }
    if (!d) throw new Problema('La scheda del libro (OPF) è danneggiata e non riesco a leggerla.');
    b.opfText = t; b.opf = d;
    b.v3 = /^3/.test(d.documentElement.getAttribute('version') || '');
    b.st = struttura(d, b.opfPath, ha);
    if (!b.st.spine.length) throw new Problema('Il libro non contiene capitoli leggibili.');
    b.meta = leggiMeta(d);
    /* Il Kobo legge solo il primo «creator»: gli altri autori, o l'autore che viene dopo il traduttore, lì non si vedono. */
    const aut = autoriDi(d); b.riunire = aut.length > 1 ? 'Sul Kobo si vede solo un autore' : aut[0] !== eli(d, 'creator')[0] ? 'Sul Kobo si vede un altro nome' : '';
    return b;
  }

  async function trovaCopertina(b, svelta) {
    const { ha, st } = b, imgs = st.manifest.filter(m => m.ok && eImg(m)), per = p => p && imgs.find(m => m.path === p);
    const nome = [...b.opf.getElementsByTagNameNS('*', 'meta')].find(m => m.getAttribute('name') === 'cover')?.getAttribute('content');
    const nota = imgs.find(m => m.props.includes('cover-image')) || (nome && (imgs.find(m => m.id === nome) || per(ha(risolvi(b.opfPath, nome)))));
    if (svelta && nota) return { path: nota.path, type: nota.type, pagine: [] };
    const cand = [st.guide.find(g => /^cover$/i.test(g.type))?.path, ...st.spine.slice(0, 3).map(s => s.item.path)]
      .filter((p, i, a) => p && ha(p) && /\.x?html?$/i.test(p) && a.indexOf(p) === i);
    const doc = [];
    for (const p of cand) {
      const d = docDa((await b.leggi(p)).t), im = [...new Set(immagini(d, p).map(x => ha(x.path)).filter(Boolean))];
      const n = lungo(d);
      doc.push({ path: p, im, breve: n < 200 && im.length < 3, pura: im.length === 1 && n < 40 });
    }
    const c = nota || per(doc.find(x => x.pura)?.im[0]) || imgs.find(m => /cover|copertina/i.test(base(m.path)));
    const pagine = doc.filter((x, i) => (c && x.breve && x.im.includes(c.path)) || (x.pura && i === 0));
    return { path: c?.path || null, type: c?.type, pagine };
  }

  /* ---------- EPUB: metadati ---------- */
  const eli = (d, n) => [...d.getElementsByTagNameNS(DC, n)];
  const metas = d => [...d.getElementsByTagNameNS('*', 'meta')];
  const affina = (d, el, prop) => { const id = el.getAttribute('id'); return id ? metas(d).filter(m => m.getAttribute('refines') === '#' + id && (!prop || m.getAttribute('property') === prop)) : []; };
  const attr = (el, n) => el.getAttributeNS(OPF, n) || el.getAttribute('opf:' + n) || '';
  const pulisci = s => (s || '').trim().replace(/\s+/g, ' ');
  const principale = d => { const t = eli(d, 'title'); return t.find(x => affina(d, x, 'title-type')[0]?.textContent.trim() === 'main') || t[0]; };
  function autoriDi(d) {
    const c = eli(d, 'creator'), ruolo = e => (attr(e, 'role') || affina(d, e, 'role')[0]?.textContent || 'aut').trim();
    const a = c.filter(e => ruolo(e) === 'aut');
    return a.length ? a : c;
  }
  const eIsbn = e => /isbn/i.test(attr(e, 'scheme')) || /^(urn:isbn:)?97[89][\d-]{10,14}$/i.test(e.textContent.trim());
  function isbnDi(d) {
    const u = d.documentElement.getAttribute('unique-identifier'), l = eli(d, 'identifier').filter(eIsbn);
    return l.find(e => e.getAttribute('id') !== u) || l[0];
  }
  const dataDi = d => { const l = eli(d, 'date'); return l.find(e => /publication/i.test(attr(e, 'event'))) || l.find(e => !attr(e, 'event')); };
  const collDi = d => metas(d).find(m => m.getAttribute('property') === 'belongs-to-collection' && (affina(d, m, 'collection-type')[0]?.textContent.trim() || 'series') === 'series');

  function leggiMeta(d) {
    const nome = n => metas(d).find(m => m.getAttribute('name') === n)?.getAttribute('content') || '';
    const a = autoriDi(d), coll = collDi(d);
    const descr = eli(d, 'description')[0]?.textContent.trim() || '';
    return {
      title: pulisci(principale(d)?.textContent),
      author: unisci(a.map(e => pulisci(e.textContent))),
      /* Calibre ripete l'ordine completo su un autore solo: in quel caso vale quello. */
      sort: (l => l.find(x => x.includes(' & ')) || (a.length > 1 ? l.map((x, i) => x || ordina(pulisci(a[i].textContent))).join(' & ') : l[0] || ''))(a.map(e => pulisci(attr(e, 'file-as') || affina(d, e, 'file-as')[0]?.textContent))),
      series: pulisci(nome('calibre:series') || coll?.textContent),
      num: pulisci(nome('calibre:series_index') || (coll && affina(d, coll, 'group-position')[0]?.textContent)).replace(/\.0+$/, ''),
      publisher: pulisci(eli(d, 'publisher')[0]?.textContent),
      date: pulisci(dataDi(d)?.textContent).replace(/T.*$/, ''),
      lang: pulisci(eli(d, 'language')[0]?.textContent),
      isbn: pulisci(isbnDi(d)?.textContent).replace(/^urn:isbn:/i, ''),
      tags: eli(d, 'subject').map(e => pulisci(e.textContent)).filter(Boolean).join('; '),
      desc: /<\w+[^>]*>/.test(descr) ? new DOMParser().parseFromString(descr.replace(/<\/(p|div)>|<br[^>]*>/gi, '\n$&'), 'text/html').body.textContent.trim() : descr,
    };
  }

  const unisci = l => l.length > 1 ? Regole.firma(l.map(Regole.dritto).join('; ')) : l[0] || '';
  const elenco = s => (s || '').split(';').map(pulisci).filter(Boolean);
  const oraIso = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');

  /* Scrive solo i campi cambiati rispetto all'originale. */
  function scriviOpf(b, m, fai) {
    const d = xml(b.opfText), o = b.meta, root = d.documentElement, ns = root.namespaceURI || OPF, pre = root.prefix ? root.prefix + ':' : '';
    let md = d.getElementsByTagNameNS('*', 'metadata')[0];
    if (!md) { md = d.createElementNS(ns, pre + 'metadata'); root.prepend(md); }
    const casa = eli(d, 'title')[0]?.parentNode || d.getElementsByTagNameNS('*', 'dc-metadata')[0] || md;
    const idLibero = p => { let i = 1; while (d.getElementById(p + i)) i++; return p + i; };
    const togli = e => { affina(d, e).forEach(x => x.remove()); e.remove(); };
    const dc = (n, t, prima) => { const e = d.createElementNS(DC, 'dc:' + n); e.textContent = t; casa.insertBefore(e, prima || null); return e; };
    const meta = (attrs, t) => { const e = d.createElementNS(ns, pre + 'meta'); for (const k in attrs) e.setAttribute(k, attrs[k]); if (t != null) e.textContent = t; md.append(e); return e; };
    const viaNome = n => metas(d).filter(x => x.getAttribute('name') === n).forEach(x => x.remove());
    const uno = (n, v, trova) => { const e = trova ? trova(d) : eli(d, n)[0]; if (!v) { if (e) togli(e); } else if (e) e.textContent = v; else dc(n, v); };
    const elem = n => d.createElementNS(ns, pre + n);
    const api = { d, meta, viaNome, idLibero, elem, tutti: n => [...d.getElementsByTagNameNS('*', n)] };

    if (m.title !== o.title) {
      const t = principale(d) || dc('title', '');
      t.textContent = m.title; affina(d, t, 'file-as').forEach(x => x.remove()); viaNome('calibre:title_sort');
    }
    if (m.author !== o.author || m.sort !== o.sort || b.riunire) {
      /* Un solo «creator», e per primo: il Kobo non guarda gli altri. */
      const vecchi = autoriDi(d), prima = eli(d, 'creator')[0];
      const segna = d.createComment(''); casa.insertBefore(segna, prima?.parentNode === casa ? prima : null);
      vecchi.forEach(togli);
      if (m.author) {
        const e = dc('creator', m.author, segna), f = m.sort || ordinaAutori(m.author);
        if (b.v3) {
          const id = idLibero('autore'); e.setAttribute('id', id);
          meta({ refines: '#' + id, property: 'role', scheme: 'marc:relators' }, 'aut');
          meta({ refines: '#' + id, property: 'file-as' }, f);
        } else { e.setAttributeNS(OPF, 'opf:role', 'aut'); e.setAttributeNS(OPF, 'opf:file-as', f); }
      }
      segna.remove();
    }
    if (m.series !== o.series || m.num !== o.num) {
      viaNome('calibre:series'); viaNome('calibre:series_index');
      for (let c; (c = collDi(d));) togli(c);
      if (m.series) {
        meta({ name: 'calibre:series', content: m.series });
        if (m.num) meta({ name: 'calibre:series_index', content: m.num });
        if (b.v3) {
          const id = idLibero('serie');
          meta({ property: 'belongs-to-collection', id }, m.series);
          meta({ refines: '#' + id, property: 'collection-type' }, 'series');
          if (m.num) meta({ refines: '#' + id, property: 'group-position' }, m.num);
        }
      }
    }
    if (m.publisher !== o.publisher) uno('publisher', m.publisher);
    if (m.date !== o.date) uno('date', m.date, dataDi);
    if (m.lang !== o.lang) uno('language', m.lang);
    if (m.desc !== o.desc) uno('description', m.desc);
    if (m.tags !== o.tags) { eli(d, 'subject').forEach(togli); elenco(m.tags).forEach(t => dc('subject', t)); }
    const u = root.getAttribute('unique-identifier');
    if (m.isbn !== o.isbn) {
      /* L'identificativo unico non si tocca: può servire a decifrare i caratteri incorporati. */
      const e = isbnDi(d), libero = e && e.getAttribute('id') !== u;
      if (!m.isbn) { if (libero) togli(e); }
      else if (libero) e.textContent = /^urn:/i.test(e.textContent.trim()) ? 'urn:isbn:' + m.isbn : m.isbn;
      else { const n = dc('identifier', b.v3 ? 'urn:isbn:' + m.isbn : m.isbn); if (!b.v3) n.setAttributeNS(OPF, 'opf:scheme', 'ISBN'); }
    }
    if (!u || !eli(d, 'identifier').some(e => e.getAttribute('id') === u)) {
      const e = eli(d, 'identifier').find(x => !eIsbn(x)) || dc('identifier', 'urn:uuid:' + crypto.randomUUID());
      if (!e.getAttribute('id')) e.setAttribute('id', idLibero('idlibro'));
      root.setAttribute('unique-identifier', e.getAttribute('id'));
    }
    fai?.(api);
    if (b.v3) {
      metas(d).filter(x => x.getAttribute('property') === 'dcterms:modified' && !x.getAttribute('refines')).forEach(x => x.remove());
      meta({ property: 'dcterms:modified' }, oraIso());
    }
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(root);
  }

  /* "Italo Calvino" -> "Calvino, Italo", tenendo unite le particelle del cognome. */
  function ordina(n) {
    if (!n || n.includes(',')) return n || '';
    const p = n.split(' ');
    if (p.length < 2) return n;
    let i = p.length - 1;
    while (i > 1 && /^(de|di|da|del|della|dello|dei|degli|dal|dalla|la|lo|le|li|van|von|der|den|du|des|mc|st\.?|san)$/i.test(p[i - 1])) i--;
    return p.slice(i).join(' ') + ', ' + p.slice(0, i).join(' ');
  }

  const ordinaAutori = (a, ordine) => Regole.autori(a, ordine).map(ordina).join(' & ');

  /* ---------- EPUB: controllo del contenuto ---------- */
  async function esamina(b, avanza) {
    const r = { rotti: new Map(), senzaRimedio: new Map(), codifica: [], mancanti: [], persi: b.st.manifest.filter(m => !m.ok), usi: new Map(), vuoti: [], capitoli: 0 };
    const usa = (p, da) => { if (!r.usi.has(p)) r.usi.set(p, new Set()); r.usi.get(p).add(da); };
    const doc = b.st.manifest.filter(m => m.ok && eDoc(m));
    let i = 0;
    for (const m of doc) {
      if (++i % 6 === 0) { avanza?.(i / doc.length); await pausa(); }
      const { t, ok } = await b.leggi(m.path), err = erroreXml(t);
      if (err || !ok) {
        const f = ripara(t, b.v3);
        if (f) r.rotti.set(m.path, f); else r.senzaRimedio.set(m.path, err);
        if (err) (r.errori ??= new Map()).set(m.path, err); else r.codifica.push(m.path);
      }
      const d = docDa(t), im = immagini(d, m.path);
      for (const x of im) { if (x.path == null) continue; const p = b.ha(x.path); if (p) usa(p, m.path); else r.mancanti.push({ doc: m.path, img: x.h }); }
      if (!im.length && lungo(d) === 0 && b.st.spine.some(s => s.item === m)) r.vuoti.push(m.path);
      r.capitoli++;
    }
    for (const m of b.st.manifest.filter(m => m.ok && /css/.test(m.type)))
      for (const x of (await b.leggi(m.path)).t.matchAll(/url\(\s*['"]?([^'")]+)/g)) { const p = b.ha(risolvi(m.path, x[1])); if (p) usa(p, m.path); }
    return b.esame = r;
  }

  const tela = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  const inBlob = (c, t = 'image/jpeg', q = .9) => new Promise((ok, no) => c.toBlob(x => x ? ok(x) : no(new Problema('Immagine non utilizzabile.')), t, q));

  async function alleggerisci(b, avanza) {
    const out = new Map(), im = b.st.manifest.filter(m => m.ok && /^image\/(jpe?g|png)/.test(m.type));
    let i = 0;
    for (const m of im) {
      avanza?.(++i / im.length);
      const src = new Blob([await b.zip.files[m.path].async('uint8array')], { type: m.type });
      if (src.size < 120e3) continue;
      let bmp; try { bmp = await createImageBitmap(src); } catch { continue; }
      const k = Math.min(1, 1440 / bmp.width, 1920 / bmp.height);
      if (k < 1 || (/jpe?g/.test(m.type) && src.size > 350e3)) {
        const c = tela(bmp.width * k, bmp.height * k), g = c.getContext('2d');
        g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height);
        const n = await inBlob(c, /png/.test(m.type) ? 'image/png' : 'image/jpeg', .82);
        if (n.size < src.size * .92) out.set(m.path, n);
      }
      bmp.close();
    }
    return b.leggere = out;
  }

  /* ---------- EPUB: ricostruzione ---------- */
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const paginaCopertina = (src, w, h, v3) => `<?xml version="1.0" encoding="UTF-8"?>
${v3 ? '<!DOCTYPE html>' : DOCTYPE2}
<html xmlns="${XH}"${v3 ? ` xmlns:epub="${EP}"` : ''}>
<head><title>Copertina</title><style type="text/css">html,body{margin:0;padding:0;text-align:center}div{margin:0;padding:0}</style></head>
<body${v3 ? ' epub:type="cover"' : ''}><div><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="${XL}" version="1.1" width="100%" height="100%" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet"><image width="${w}" height="${h}" xlink:href="${esc(src)}"/></svg></div></body>
</html>`;

  /* Restituisce uno zip in memoria, identico a quello che verrà salvato. */
  async function assembla(b, { meta, cop, ripara: rip, leggere }) {
    const JSZip = await lib('zip'), z = new JSZip(), b0 = dir(b.opfPath), metti = (p, x, o) => z.file(p, x, { createFolders: false, ...o });
    metti('mimetype', 'application/epub+zip', { compression: 'STORE' });
    for (const n of b.nomi) if (n !== 'mimetype' && !/^__MACOSX\/|(^|\/)(\.DS_Store|Thumbs\.db)$/.test(n)) z.files[n] = b.zip.files[n];
    if (b.senzaContainer) metti('META-INF/container.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="${esc(b.opfPath)}" media-type="application/oebps-package+xml"/></rootfiles></container>`);
    if (rip && b.esame) for (const [p, t] of b.esame.rotti) metti(p, t);
    if (leggere && b.leggere) for (const [p, x] of b.leggere) metti(p, x, { compression: 'STORE' });

    let pagNuova = null, imgPath = null, svg = [];
    if (cop) {
      imgPath = b0 + 'copertina-officina.jpg';
      metti(imgPath, cop.blob, { compression: 'STORE' });
      for (const p of b.cop.pagine) {
        if (p.pura) { metti(p.path, paginaCopertina(relativo(p.path, imgPath), cop.w, cop.h, b.v3)); svg.push(p.path); continue; }
        const t = rip && b.esame?.rotti.get(p.path) || (await b.leggi(p.path)).t, d = xml(t, 'application/xhtml+xml');
        if (!d) continue;
        for (const x of immagini(d, p.path)) if (b.ha(x.path) === b.cop.path) {
          const h = relativo(p.path, imgPath);
          if (x.e.localName === 'img') x.e.setAttribute('src', h);
          else { x.e.removeAttribute('href'); x.e.setAttributeNS(XL, 'xlink:href', h); }
        }
        metti(p.path, serializza(d));
      }
      if (!b.cop.pagine.length) { pagNuova = b0 + 'copertina-officina.xhtml'; metti(pagNuova, paginaCopertina('copertina-officina.jpg', cop.w, cop.h, b.v3)); }
    }

    const opf = scriviOpf(b, meta, a => {
      const voci = a.tutti('item'), man = a.tutti('manifest')[0], per = p => voci.find(e => (b.ha(risolvi(b.opfPath, e.getAttribute('href') || '')) || '') === p);
      const prop = (e, via, metti) => {
        const s = new Set((e.getAttribute('properties') || '').split(/\s+/).filter(Boolean));
        if (via) s.delete(via); if (metti) s.add(metti);
        s.size ? e.setAttribute('properties', [...s].join(' ')) : e.removeAttribute('properties');
      };
      if (rip) for (const m of b.st.manifest) if (!m.ok) {
        a.tutti('itemref').filter(e => e.getAttribute('idref') === m.id).forEach(e => e.remove());
        voci.filter(e => e.getAttribute('id') === m.id).forEach(e => e.remove());
      }
      if (!cop) return;
      voci.forEach(e => prop(e, 'cover-image'));
      const voce = (href, tipo, id) => {
        let e = voci.find(x => x.getAttribute('href') === href);
        if (!e) { e = a.elem('item'); e.setAttribute('id', a.idLibero(id)); e.setAttribute('href', href); man.append(e); }
        e.setAttribute('media-type', tipo); return e;
      };
      const im = voce('copertina-officina.jpg', 'image/jpeg', 'copertina-img');
      if (b.v3) prop(im, null, 'cover-image');
      a.viaNome('cover'); a.meta({ name: 'cover', content: im.getAttribute('id') });
      if (b.v3) for (const p of svg) { const e = per(p); if (e) prop(e, null, 'svg'); }
      if (pagNuova) {
        const e = voce('copertina-officina.xhtml', 'application/xhtml+xml', 'copertina-pag');
        if (b.v3) prop(e, null, 'svg');
        const r = a.elem('itemref'); r.setAttribute('idref', e.getAttribute('id')); a.tutti('spine')[0].prepend(r);
        let g = a.tutti('guide')[0];
        if (!g && !b.v3) { g = a.elem('guide'); a.d.documentElement.append(g); }
        if (g) { const x = a.elem('reference'); x.setAttribute('type', 'cover'); x.setAttribute('title', 'Copertina'); x.setAttribute('href', 'copertina-officina.xhtml'); g.prepend(x); }
      }
      /* La vecchia copertina si elimina solo se nessun'altra pagina la usa. */
      const v = b.cop.path;
      if (v && v !== imgPath && b.esame && [...(b.esame.usi.get(v) || [])].every(p => b.cop.pagine.some(x => x.path === p))) { per(v)?.remove(); delete z.files[v]; }
    });
    metti(b.opfPath, opf);
    return { zip: z, opf };
  }

  /* Vista di lettura costruita sullo zip finale: l'anteprima mostra ciò che arriverà sul Kobo. */
  async function vista(b, dati) {
    const { zip, opf } = await assembla(b, dati), min = new Map(Object.keys(zip.files).map(n => [n.toLowerCase(), n]));
    const ha = p => p == null ? null : zip.files[p] ? p : min.get(p.toLowerCase()) || null;
    const st = struttura(xml(opf), b.opfPath, ha), leggi = leggiDa(zip), toc = await indice(st, leggi).catch(() => []);
    const sez = st.spine.filter(s => s.item.ok).map(s => s.item.path), nuova = !b.cop.pagine.length && dati.cop;
    const voci = [];
    sez.forEach((p, i) => {
      const t = toc.filter(x => ha(x.path) === p && x.t);
      if (i === 0 && (nuova || b.cop.pagine.some(x => x.path === p)) && !t.length) voci.push({ i, hash: '', t: 'Copertina', l: 0 });
      else if (t.length) t.forEach((x, k) => voci.push({ i, hash: k ? x.hash : '', t: x.t, l: x.l }));
      else voci.push({ i, hash: '', t: `Sezione ${i + 1}`, l: 0 });
    });
    return { zip, ha, st, leggi, sez, voci };
  }

  async function salvaEpub(b, dati) {
    const { zip } = await assembla(b, dati);
    return zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  }

  /* ---------- PDF ---------- */
  async function apriPdf(blob) {
    const dati = new Uint8Array(await blob.arrayBuffer()), js = await lib('pdfjs');
    let doc;
    try { doc = await js.getDocument({ data: dati.slice(), isEvalSupported: false }).promise; }
    catch (e) { throw new Problema(e?.name === 'PasswordException' ? 'Il PDF è protetto da password: aprilo e salvane una copia senza password, poi ricaricalo.' : 'Il PDF è danneggiato e non riesco ad aprirlo.'); }
    const b = { kind: 'pdf', blob, dati, doc, pagine: doc.numPages, fogli: { n: doc.numPages, stampa: true }, blocco: '' };
    try { const { PDFDocument } = await lib('pdflib'); await PDFDocument.load(dati, { updateMetadata: false }); }
    catch (e) { b.blocco = /encrypt/i.test(e.message) ? 'Questo PDF è protetto contro le modifiche: puoi vederlo, rinominarlo e inviarlo, ma dettagli e copertina restano quelli originali.' : 'La struttura di questo PDF non permette modifiche: puoi vederlo, rinominarlo e inviarlo così com’è.'; }
    const { info = {}, metadata: x } = await doc.getMetadata().catch(() => ({}));
    b.meta = metaPdf(info, x);
    let testo = 0;
    for (let i = 1; i <= Math.min(b.pagine, 6); i++) testo += (await (await doc.getPage(i)).getTextContent().catch(() => ({ items: [] }))).items.reduce((s, y) => s + (y.str || '').trim().length, 0);
    b.testo = testo;
    return b;
  }
  function metaPdf(info, x) {
    const g = k => { const v = x?.get?.(k); return pulisci(Array.isArray(v) ? v.join('; ') : v); };
    return {
      title: pulisci(info.Title) || g('dc:title'), author: pulisci(info.Author) || unisci([x?.get?.('dc:creator') || []].flat().map(pulisci)), sort: '', series: '', num: '',
      publisher: g('dc:publisher'), date: g('dc:date').replace(/T.*$/, ''), lang: pulisci(info.Language) || g('dc:language'), isbn: '',
      tags: elenco((pulisci(info.Keywords) || g('dc:subject')).replace(/,/g, ';')).join('; '), desc: (info.Subject || '').trim() || g('dc:description'),
    };
  }

  async function paginaPdf(b, n, larg, alt) {
    const p = await b.doc.getPage(n), v0 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: Math.min(larg / v0.width, alt / v0.height) });
    const c = tela(v.width, v.height), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await p.render({ canvasContext: g, viewport: v }).promise;
    return c;
  }

  const xmp = m => {
    const li = (t, v) => v.map(x => `<rdf:li${t === 'Alt' ? ' xml:lang="x-default"' : ''}>${esc(x)}</rdf:li>`).join('');
    const c = (n, t, v) => v.length ? `<dc:${n}><rdf:${t}>${li(t, v)}</rdf:${t}></dc:${n}>` : '';
    return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="${DC}" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><dc:format>application/pdf</dc:format>` +
      c('title', 'Alt', [m.title].filter(Boolean)) + c('creator', 'Seq', Regole.autori(m.author)) + c('description', 'Alt', [m.desc].filter(Boolean)) + c('publisher', 'Bag', elenco(m.publisher)) +
      c('subject', 'Bag', elenco(m.tags)) + c('language', 'Bag', [m.lang].filter(Boolean)) + c('date', 'Seq', [m.date].filter(Boolean)) +
      (m.tags ? `<pdf:Keywords>${esc(m.tags)}</pdf:Keywords>` : '') + `</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  };

  async function salvaPdf(b, { meta: m, cop, pdfCop }) {
    const L = await lib('pdflib'), d = await L.PDFDocument.load(b.dati, { updateMetadata: false }), N = L.PDFName.of;
    if (Object.keys(m).some(k => m[k] !== b.meta[k])) {
      d.setTitle(m.title); d.setAuthor(m.author); d.setSubject(m.desc); d.setKeywords([elenco(m.tags).join('; ')]);
      if (m.lang) d.setLanguage(m.lang);
      d.setModificationDate(new Date());
      const s = d.context.stream(new TextEncoder().encode(xmp(m)), { Type: 'Metadata', Subtype: 'XML' });
      d.catalog.set(N('Metadata'), d.context.register(s));
    }
    if (cop) {
      const im = await d.embedJpg(await cop.blob.arrayBuffer()), p1 = d.getPage(0), w = p1.getWidth(), h = w * cop.h / cop.w;
      let p = p1;
      if (pdfCop === 'sostituisci') {
        /* Si svuota la pagina invece di eliminarla, così segnalibri e collegamenti restano validi. */
        for (const k of ['Contents', 'Annots', 'CropBox', 'TrimBox', 'BleedBox', 'ArtBox', 'UserUnit']) p.node.delete(N(k));
        p.setRotation(L.degrees(0)); p.setMediaBox(0, 0, w, h); p.setCropBox(0, 0, w, h);
      } else p = d.insertPage(0, [w, h]);
      p.drawImage(im, { x: 0, y: 0, width: w, height: h });
    }
    return new Blob([await d.save()], { type: 'application/pdf' });
  }

  async function apri(blob, nome) {
    const t = new Uint8Array(await blob.slice(0, 1024).arrayBuffer()), s = String.fromCharCode(...t);
    if (Regole.eFumetto(nome) || s.startsWith('Rar!')) return Fumetti.apri(blob, nome);
    if (s.includes('%PDF-')) return apriPdf(blob);
    if (s.startsWith('PK')) return apriEpub(blob);
    throw new Problema(/\.acsm$/i.test(nome) ? 'I file .acsm sono ricevute di Adobe, non libri: aprili con Adobe Digital Editions.' : 'Formato non riconosciuto: qui puoi caricare EPUB, PDF e fumetti CBR o CBZ.');
  }

  return { Problema, lib, apri, zipDa, scheda, metaPdf, esamina, alleggerisci, vista, salvaEpub, salvaPdf, paginaPdf, tela, inBlob, ordina, ordinaAutori, elenco, pulisci, risolvi, versoHtml, immagini, eImg, base, XL };
})();
