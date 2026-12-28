/* Il registro del Kobo: `.kobo/KoboReader.sqlite`, sul lettore collegato col cavo.
   Dice quali libri sono davvero sul lettore e a che punto sei. Si legge soltanto, non si scrive mai.
   Funzioni pure: non toccano né la pagina né Drive. */
const Kobo = (() => {
  class Illeggibile extends Error {}
  const VOLUTE = ['ContentID', 'ContentType', 'BookID', 'Title', 'Attribution', 'ReadStatus', '___PercentRead', '___FileSize', 'IsDownloaded'];

  /* ---------- lettore minimo di SQLite: una tabella, tutte le righe ---------- */
  function apri(u, wal) {
    const v = new DataView(u.buffer, u.byteOffset, u.length);
    if (u.length < 512 || new TextDecoder().decode(u.subarray(0, 15)) !== 'SQLite format 3') throw new Illeggibile('Questo file non è il registro del Kobo.');
    const lunga = v.getUint16(16) === 1 ? 65536 : v.getUint16(16), utile = lunga - u[20], testo = new TextDecoder(['', 'utf-8', 'utf-16le', 'utf-16be'][v.getUint32(56)] || 'utf-8'), nuove = correzioni(wal, lunga);
    const pagina = n => { const p = nuove.get(n) || u.subarray((n - 1) * lunga, n * lunga); if (p.length < lunga) throw new Illeggibile('Il registro del Kobo è incompleto.'); return p; };
    return { pagina, utile, testo };
  }
  /* Le ultime modifiche possono stare nel file «-wal» e non ancora nel registro: valgono fino all'ultima conferma. */
  function correzioni(w, lunga) {
    const r = new Map(); if (!w || w.length < 32) return r;
    const v = new DataView(w.buffer, w.byteOffset, w.length); if ((v.getUint32(0) & ~1) !== 0x377f0682 || v.getUint32(8) !== lunga) return r;
    let attesa = [];
    for (let i = 32; i + 24 + lunga <= w.length; i += 24 + lunga) {
      if (v.getUint32(i + 8) !== v.getUint32(16) || v.getUint32(i + 12) !== v.getUint32(20)) break;
      attesa.push([v.getUint32(i), w.subarray(i + 24, i + 24 + lunga)]);
      if (v.getUint32(i + 4)) { for (const [n, p] of attesa) r.set(n, p); attesa = []; }
    }
    return r;
  }
  function numero(p, i) { let n = 0; for (let k = 0; k < 8; k++) { const b = p[i++]; n = n * 128 + (b & 127); if (b < 128) return [n, i]; } return [n * 256 + p[i++], i]; }
  /* Il contenuto di una riga, seguendo le pagine in più quando non sta in una sola. */
  function contenuto({ pagina, utile }, p, i, lungo) {
    const max = utile - 35; if (lungo <= max) return p.subarray(i, i + lungo);
    const min = ((utile - 12) * 32 / 255 | 0) - 23, k = min + (lungo - min) % (utile - 4), qui = k <= max ? k : min, r = new Uint8Array(lungo);
    r.set(p.subarray(i, i + qui)); let n = new DataView(p.buffer, p.byteOffset + i + qui, 4).getUint32(0), scritti = qui, giri = 0;
    while (n && scritti < lungo && giri++ < 1e5) { const q = pagina(n), z = Math.min(utile - 4, lungo - scritti); r.set(q.subarray(4, 4 + z), scritti); scritti += z; n = new DataView(q.buffer, q.byteOffset, 4).getUint32(0); }
    return r;
  }
  function* righe(db, radice) {
    const coda = [radice], viste = new Set();
    while (coda.length) {
      const n = coda.pop(); if (viste.has(n)) continue; viste.add(n);
      const p = db.pagina(n), t = n === 1 ? 100 : 0, v = new DataView(p.buffer, p.byteOffset, p.length), tipo = p[t], quante = v.getUint16(t + 3);
      if (tipo === 5) { coda.push(v.getUint32(t + 8)); for (let k = quante - 1; k >= 0; k--) coda.push(v.getUint32(v.getUint16(t + 12 + k * 2))); }
      else if (tipo === 13) for (let k = 0; k < quante; k++) { let i = v.getUint16(t + 8 + k * 2), lungo; [lungo, i] = numero(p, i); [, i] = numero(p, i); yield contenuto(db, p, i, lungo); }
      else throw new Illeggibile('Il registro del Kobo ha una forma che non conosco.');
    }
  }
  /* I valori delle sole colonne chieste, nell'ordine in cui sono chieste. */
  function valori(db, r, quali) {
    const v = new DataView(r.buffer, r.byteOffset, r.length), max = Math.max(...quali), out = quali.map(() => null); let [fine, i] = numero(r, 0), d = fine;
    for (let c = 0; i < fine && c <= max; c++) {
      let t; [t, i] = numero(r, i); const n = t < 5 ? t : t === 5 ? 6 : t < 8 ? 8 : t < 12 ? 0 : (t - 12 - t % 2) / 2, k = quali.indexOf(c);
      if (k >= 0) out[k] = !t ? null : t === 8 ? 0 : t === 9 ? 1 : t === 7 ? v.getFloat64(d) : t < 7 ? intero(v, d, n) : t % 2 ? db.testo.decode(r.subarray(d, d + n)) : null;
      d += n;
    }
    return out;
  }
  function intero(v, i, n) { let x = v.getInt8(i); for (let k = 1; k < n; k++) x = x * 256 + v.getUint8(i + k); return x; }
  function colonne(sql) {
    const dentro = sql.slice(sql.indexOf('(') + 1, sql.lastIndexOf(')')).replace(/--[^\n]*/g, ''), l = []; let p = 0, s = '', q = '';
    for (const c of dentro) { if (q) { if (c === q) q = ''; } else if (c === "'" || c === '"' || c === '`') q = c; else if (c === '(') p++; else if (c === ')') p--; if (c === ',' && !p && !q) { l.push(s); s = ''; } else s += c; }
    return [...l, s].map(x => x.trim()).filter(x => x && !/^(primary\s+key|unique|check|foreign\s+key|constraint)\b/i.test(x)).map(x => x.match(/^(?:"([^"]+)"|`([^`]+)`|\[([^\]]+)\]|(\S+))/).slice(1).find(Boolean));
  }

  /* I libri presenti sul Kobo: { id, titolo, autore, dim, letto } con letto da 0 a 100. I capitoli e i libri solo in vetrina restano fuori. */
  function leggi(u, wal) {
    const db = apri(u, wal); let tav = null;
    for (const r of righe(db, 1)) { const [tipo, nome, radice, sql] = valori(db, r, [0, 1, 3, 4]); if (tipo === 'table' && /^content$/i.test(nome)) { tav = { radice, sql }; break; } }
    if (!tav || /without\s+rowid/i.test(tav.sql)) throw new Illeggibile('In questo file non trovo l’elenco dei libri del Kobo.');
    const col = colonne(tav.sql).map(c => c.toLowerCase()), quali = VOLUTE.map(c => col.indexOf(c.toLowerCase())), ci = quali.filter(i => i >= 0), l = [];
    if (quali[0] < 0 || quali[3] < 0) throw new Illeggibile('In questo file non trovo l’elenco dei libri del Kobo.');
    for (const r of righe(db, tav.radice)) {
      const x = valori(db, r, ci), [id, tipo, capitoloDi, titolo, autore, stato, perc, dim, scaricato] = quali.map(i => i < 0 ? null : x[ci.indexOf(i)]);
      if (+tipo !== 6 || capitoloDi || !id || /^(false|0)$/i.test(String(scaricato))) continue;
      l.push({ id: String(id), titolo: titolo || '', autore: autore || '', dim: +dim || 0, letto: +stato === 2 ? 100 : +stato ? Math.min(99, Math.max(1, Math.round(+perc || 0))) : 0 });
    }
    return l;
  }
  const PRIMA = 'file:///mnt/onboard/';
  /* Dove sta il libro sul disco del Kobo, se il registro lo dice. */
  function percorso(id) { if (!id.startsWith(PRIMA)) return null; const p = id.slice(PRIMA.length); try { return decodeURIComponent(p).split('/'); } catch { return p.split('/'); } }

  /* A ogni file della cartella il suo libro sul Kobo, se c'è. Prima il codice di Drive o il nome del file, anche quello di prima; poi titolo e autore.
     Se le dimensioni sono diverse, sul Kobo c'è una versione precedente. */
  function abbina(file, libri, { scheda, nomiPrima = () => [] }) {
    const R = Regole, k = n => R.chiaro(R.senzaEst(n)), perNome = new Map(), perLibro = new Map(), perTitolo = new Map(), r = new Map(), usati = new Set();
    const metti = (m, c, x) => { if (c && c !== '|') (m.get(c) || m.set(c, []).get(c)).push(x); };
    for (const x of libri) { const p = percorso(x.id) || x.id.split(/[/#?]/); metti(perNome, k(p[p.length - 1] || ''), x); metti(perLibro, x.titolo && R.libro({ titolo: x.titolo, autore: x.autore }), x); metti(perTitolo, k(x.titolo), x); }
    for (const f of file) {
      /* Il titolo di un fumetto sul Kobo è il nome del file. */
      const s = R.eFumetto(f) ? null : scheda(f), l = [...new Set([...libri.filter(x => x.id.includes(f.id)), ...[f.name, ...nomiPrima(f)].flatMap(n => perNome.get(k(n)) || []), ...(s ? perLibro.get(R.libro(s)) || [] : R.eFumetto(f) ? perTitolo.get(k(f.name)) || [] : [])])];
      if (!l.length) continue; const x = l.find(x => x.dim === f.size) || l.find(x => !x.dim) || l[0];
      l.forEach(x => usati.add(x)); r.set(f.id, { uguale: !x.dim || x.dim === f.size, letto: Math.max(...l.map(x => x.letto)) });
    }
    return { trovati: r, altri: libri.filter(x => !usati.has(x)).length };
  }
  return { Illeggibile, leggi, abbina, percorso };
})();
