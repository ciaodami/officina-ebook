/* Legge gli archivi RAR, cioè i fumetti .cbr, fuori dalla pagina: gira come Worker.
   Si legge soltanto: la licenza di UnRAR non permette di creare RAR.
   Riceve { n, cosa: 'elenco' | 'estrai', blob, quali } e risponde con lo stesso n. */
importScripts('lib/unrar.js');

const FR = new FileReaderSync(), NOME = 'a.rar';
/* Il decodificatore chiede i byte poco alla volta. Qui arrivano dal file a blocchi, così un archivio da 300 MB non entra mai tutto in memoria.
   Saltando da un'intestazione all'altra bastano blocchi piccoli, leggendo di seguito crescono. */
class Lettore {
  constructor(blob) { this.blob = blob; this.pos = 0; this.da = 0; this.u = new Uint8Array(0); this.passo = 8192; }
  leggi(n) {
    n = Math.max(0, Math.min(n, this.blob.size - this.pos)); if (!n) return new Uint8Array(0);
    let i = this.pos - this.da;
    if (i < 0 || i + n > this.u.length) {
      this.passo = this.pos === this.da + this.u.length ? Math.min(this.passo * 4, 1 << 20) : 8192;
      this.da = this.pos; this.u = new Uint8Array(FR.readAsArrayBuffer(this.blob.slice(this.pos, this.pos + Math.max(n, this.passo)))); i = 0;
    }
    this.pos += n; return this.u.subarray(i, i + n);
  }
  vai(p, da) { const x = da === 'SET' ? p : da === 'CUR' ? this.pos + p : this.blob.size - p; if (x < 0) return false; this.pos = x; if (x > this.blob.size) this.oltre = true; return true; }
}

let U = null, dentro = null, fuori = new Map(), fd = 2;
const ospite = {
  open: n => n === NOME ? 1 : 0,
  create() { fuori.set(++fd, { p: [], n: 0 }); return fd; },
  close() {},
  read(f, dove, n) { if (f !== 1) return -1; const u = dentro.leggi(n); U.HEAPU8.set(u, dove); return u.length; },
  write(f, da, n) { const x = fuori.get(f); if (!x) return false; x.p.push(U.HEAPU8.slice(da, da + n)); x.n += n; return true; },
  tell(f) { return f === 1 ? dentro.pos : fuori.get(f)?.n ?? -1; },
  seek(f, p, da) { return f === 1 ? dentro.vai(p, da) : true; },
};
const pronto = (async () => {
  const r = await fetch('lib/unrar.wasm'); if (!r.ok) throw new Error('unrar.wasm ' + r.status);
  U = await Module({ wasmBinary: await r.arrayBuffer() }); U.extractor = ospite;
})();

const GUAI = { 11: 'memoria', 22: 'password', 24: 'password' };
class Guaio extends Error { constructor(codice) { super('RAR ' + codice); this.tipo = GUAI[codice] || 'rotto'; } }

/* Scorre l'archivio dall'inizio. `vuole(i, voce)` dice se estrarre, `dato(i, voce, pezzi)` riceve i byte e risponde true quando basta. */
function scorri(blob, elenco, { vuole, dato, voce }) {
  dentro = new Lettore(blob); fuori.clear();
  const a = new U.RarArchive();
  try {
    const t = a.open(NOME, '', elenco); if (t.state.errCode) throw new Guaio(t.state.errCode);
    if (t.flags & 0x80) throw new Guaio(22);
    for (let i = 0; ; i++) {
      const h = a.getFileHeader(); if (h.state.errCode === 10) break; if (h.state.errCode) throw new Guaio(h.state.errCode);
      const v = { i, nome: h.name.replace(/\\/g, '/'), dim: h.unpSize, dentro: h.packSize, cripto: !!(h.flags & 4), cartella: !!(h.flags & 0x20) };
      voce?.(v); const si = !!vuole?.(i, v);
      const r = a.readFile(!si); if (r.errCode) throw new Guaio(r.errCode);
      if (si) { const p = [...fuori.values()].flatMap(x => x.p); fuori.clear(); if (dato(i, v, p)) break; }
    }
    /* Una voce che finisce oltre la fine del file: l'archivio è arrivato solo in parte. */
    return { flags: t.flags, oltre: dentro.oltre };
  } finally { a.delete(); fuori.clear(); dentro = null; }
}

const FAI = {
  elenco({ blob }) {
    const voci = []; let t, tronco = '';
    /* Di un archivio arrivato solo in parte si tengono le voci già lette. */
    try { t = scorri(blob, true, { voce: v => voci.push(v) }); if (t.oltre) tronco = 'rotto'; } catch (e) { if (!voci.length || e.tipo === 'password') throw e; tronco = e.tipo; }
    return { voci, solido: !!(t?.flags & 8), volume: !!(t?.flags & 1), tronco };
  },
  estrai({ blob, quali, n }) {
    const s = new Set(quali);
    if (s.size) scorri(blob, false, { vuole: i => s.has(i), dato(i, v, p) { postMessage({ n, i, blob: new Blob(p) }); s.delete(i); return !s.size; } });
    if (s.size) throw new Guaio(13);
  },
};
let coda = Promise.resolve();
onmessage = ({ data: d }) => {
  coda = coda.then(async () => {
    try { await pronto; postMessage({ n: d.n, ok: FAI[d.cosa](d) ?? true }); }
    catch (e) { postMessage({ n: d.n, guaio: e.tipo || (/memory/i.test(e.message) ? 'memoria' : 'interno'), testo: String(e.message || e) }); }
  });
};
