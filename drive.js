/* Collegamento diretto a Google Drive. Non tocca l'interfaccia.
   Il permesso arriva dal ponte (ponte.gs), poi si parla con l'API di Drive senza intermediari. */
const Drive = (() => {
  const C = self.OFFICINA, CAMPI = 'id,name,mimeType,size,md5Checksum,sha256Checksum,headRevisionId,modifiedTime,createdTime,parents,trashed,webViewLink,capabilities/canEdit,capabilities/canTrash,appProperties';
  const CARTELLA = 'application/vnd.google-apps.folder';

  class Errore extends Error { constructor(tipo, testo) { super(testo); this.tipo = tipo; } }
  const attendi = ms => new Promise(r => setTimeout(r, ms));
  const mem = { get(k) { try { return JSON.parse(localStorage.getItem('officina-' + k)); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem('officina-' + k) : localStorage.setItem('officina-' + k, JSON.stringify(v)); } catch {} } };

  /* ---------- chiave e codice di collegamento ---------- */
  const b64 = u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const daB64 = s => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const esa = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const sha = async x => esa(await crypto.subtle.digest('SHA-256', typeof x === 'string' ? new TextEncoder().encode(x) : await x.arrayBuffer()));

  let ponte = mem.get('ponte'), permesso = mem.get('permesso'), inVolo = null;

  function indirizzoValido(u) {
    try {
      u = String(u).trim(); if (u.indexOf(C.ponte) > 0) u = u.slice(u.indexOf(C.ponte));
      const x = new URL(u, C.ponte);
      return x.href.startsWith(C.ponte) && /^\/(a\/)?macros\/.+\/exec$/.test(x.pathname) ? x.origin + x.pathname : null;
    } catch { return null; }
  }
  /* La chiave in attesa resta la stessa finché il collegamento non riesce: così lo script copiato resta valido. */
  function chiaveNuova() {
    let k = mem.get('chiave'); if (!k) { k = b64(crypto.getRandomValues(new Uint8Array(32))); mem.set('chiave', k); }
    return k;
  }
  async function script() { return (await (await fetch('ponte.gs', { cache: 'no-cache' })).text()).replace('__IMPRONTA__', await sha(chiaveNuova())); }
  const codice = () => ponte && b64(new TextEncoder().encode(ponte.u.replace(C.ponte, ''))) + '.' + ponte.k;
  function leggiCodice(t) {
    const m = String(t).match(/(?:#collega=)?([\w-]{16,})\.([\w-]{40,50})\s*$/); if (!m) return null;
    try { const u = indirizzoValido(daB64(m[1])); return u && { u, k: m[2] }; } catch { return null; }
  }

  /* Si collega solo se il ponte risponde e Drive accetta il permesso: altrimenti resta com'era. */
  async function collega(nuovo) {
    const prima = ponte, p0 = permesso;
    ponte = nuovo; permesso = null;
    try { const { user } = await (await chiama(C.api + '/about?fields=user(emailAddress,displayName)')).json(); ponte.chi = user?.emailAddress || ''; }
    catch (e) { ponte = prima; permesso = p0; mem.set('permesso', p0); throw e; }
    mem.set('ponte', ponte); mem.set('chiave', null);
    return ponte;
  }
  function scollega() { ponte = permesso = null; mem.set('ponte', null); mem.set('permesso', null); }

  /* ---------- permesso temporaneo ---------- */
  async function chiedi(rifiutato) {
    if (!ponte) throw new Errore('scollegato', 'Google Drive non è collegato.');
    if (permesso && permesso.t !== rifiutato && Date.now() < permesso.fino) return permesso.t;
    return inVolo ??= (async () => {
      let r, t;
      try { r = await fetch(ponte.u, { method: 'POST', body: JSON.stringify({ chiave: ponte.k }), credentials: 'omit', cache: 'no-store' }); t = await r.text(); }
      catch { throw navigator.onLine === false ? new Errore('rete', 'Sei senza connessione.') : new Errore('ponte', 'Lo script di collegamento non risponde. Se è la prima volta, controlla che «Chi può accedere» sia «Chiunque».'); }
      let x; try { x = JSON.parse(t); } catch { throw new Errore('ponte', 'Lo script di collegamento ha risposto in modo inatteso. Controlla di averlo incollato per intero e di aver creato un deployment di tipo «App web».'); }
      if (!x.permesso) throw new Errore('chiave', 'Lo script non riconosce questo dispositivo: serve un nuovo codice di collegamento.');
      permesso = { t: x.permesso, fino: Date.now() + 25 * 60e3 }; mem.set('permesso', permesso);
      return permesso.t;
    })().finally(() => { inVolo = null; });
  }

  async function traduci(r) {
    let m = '', q = ''; try { const e = (await r.json()).error; m = e.message || ''; q = e.errors?.[0]?.reason || e.status || ''; } catch {}
    if (r.status === 404) return new Errore('assente', 'Su Drive questo file non c’è più.');
    if (/storageQuota/i.test(q)) return new Errore('spazio', 'Lo spazio su Google Drive è finito: libera un po’ di posto e riprova.');
    if (/accessNotConfigured|SERVICE_DISABLED/i.test(q) || /has not been used in project|is disabled/i.test(m)) return new Errore('servizio', 'Nello script manca il servizio «Drive API»: aggiungilo dalla voce «Servizi», poi riprova.');
    if (/insufficient/i.test(q + m) && r.status === 403) return new Errore('permesso', 'Google non permette di modificare questo file.');
    if (/rate|limit/i.test(q) || r.status === 429) return new Errore('limite', 'Troppe richieste a Google Drive: aspetta qualche secondo e riprova.');
    if (r.status >= 500) return new Errore('google', 'Google Drive non risponde in questo momento. Riprova tra poco.');
    if (r.status === 401) return new Errore('chiave', 'Google ha rifiutato l’accesso. Prova a ricollegare Drive.');
    return new Errore('altro', 'Google Drive ha rifiutato la richiesta' + (m ? ': ' + m.slice(0, 160) : '.'));
  }
  /* ripeti: solo per richieste che si possono rifare senza creare doppioni. */
  async function chiama(url, opt = {}, ripeti = true) {
    let t = await chiedi(), scaduto = false;
    for (let i = 0; ; i++) {
      let r;
      try { r = await fetch(url, { ...opt, headers: { ...opt.headers, Authorization: 'Bearer ' + t } }); }
      catch { if (ripeti && i < 2 && navigator.onLine !== false) { await attendi(700 * 2 ** i); continue; } throw new Errore('rete', navigator.onLine === false ? 'Sei senza connessione.' : 'La connessione con Google Drive si è interrotta. Riprova.'); }
      if (r.ok) return r;
      if (r.status === 401 && !scaduto) { scaduto = true; t = await chiedi(t); continue; }
      const e = await traduci(r);
      if (ripeti && i < 3 && (e.tipo === 'limite' || e.tipo === 'google')) { await attendi(700 * 2 ** i + Math.random() * 400); continue; }
      throw e;
    }
  }

  /* ---------- lettura ---------- */
  const q = s => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  const versione = f => f.md5Checksum || f.headRevisionId || f.modifiedTime;
  const eLibro = f => /\.(epub|pdf|cbr|cbz)$/i.test(f.name) || /^application\/(epub\+zip|pdf|x-cb[rz]|vnd\.comicbook.*)$/.test(f.mimeType);
  async function cerca(query) {
    const out = []; let t = '';
    do {
      const p = new URLSearchParams({ q: query, pageSize: '1000', fields: `nextPageToken,files(${CAMPI})` }); if (t) p.set('pageToken', t);
      const x = await (await chiama(C.api + '/files?' + p)).json(); out.push(...(x.files || [])); t = x.nextPageToken || '';
    } while (t);
    return out;
  }
  const cartelle = nome => cerca(`mimeType = '${CARTELLA}' and name = ${q(nome)} and trashed = false`);
  const file = async id => (await chiama(`${C.api}/files/${encodeURIComponent(id)}?fields=${CAMPI}`)).json();

  /* Tutti i libri della cartella, comprese le sottocartelle. */
  async function elenco(radice) {
    const libri = [], viste = new Set([radice]); let giro = [radice];
    for (let l = 0; giro.length && l < 6; l++) {
      const dopo = [];
      for (let i = 0; i < giro.length; i += 20) {
        for (const f of await cerca(`(${giro.slice(i, i + 20).map(id => q(id) + ' in parents').join(' or ')}) and trashed = false`)) {
          if (f.mimeType === CARTELLA) { if (!viste.has(f.id)) { viste.add(f.id); dopo.push(f.id); } } else if (eLibro(f)) libri.push({ ...f, size: +f.size || 0, ver: versione(f) });
        }
      }
      giro = dopo;
    }
    return libri;
  }

  async function corpo(r, totale, avanza) {
    if (!avanza || !r.body?.getReader) return r.blob();
    const pezzi = [], l = r.body.getReader(); let n = 0;
    for (let x; !(x = await l.read()).done;) { pezzi.push(x.value); n += x.value.length; avanza(totale ? Math.min(1, n / totale) : 0); }
    return new Blob(pezzi);
  }
  async function scarica(f, avanza) {
    for (let i = 0; ; i++) {
      try {
        const b = await corpo(await chiama(`${C.api}/files/${f.id}?alt=media`), f.size, avanza);
        if (f.size && b.size !== f.size) throw new Errore('rete', 'Il libro non è arrivato per intero. Riprova.');
        return b;
      } catch (e) { if (i || (e instanceof Errore && e.tipo !== 'rete')) throw e instanceof Errore ? e : new Errore('rete', 'La connessione si è interrotta durante lo scaricamento. Riprova.'); }
    }
  }
  async function pezzo(f, da, a) {
    a = Math.min(a, f.size - 1);
    const r = await chiama(`${C.api}/files/${f.id}?alt=media`, { headers: { Range: `bytes=${da}-${a}` } }), u = new Uint8Array(await r.arrayBuffer());
    return r.status === 206 ? u : u.subarray(da, a + 1);
  }

  /* Un EPUB aperto a distanza: si scaricano solo l'indice e i file richiesti. */
  const archivio = f => Motore.zipDa((da, a) => pezzo(f, da, a), f.size, () => scarica(f));

  /* ---------- scrittura ---------- */
  const TIPI = { pdf: 'application/pdf', cbr: 'application/x-cbr', cbz: 'application/x-cbz' }, tipoDi = nome => TIPI[nome.split('.').pop().toLowerCase()] || 'application/epub+zip';
  const FERMO = () => new Errore('fermo', 'Invio fermato.');
  function spedisci(url, blob, avanza, stop) {
    return new Promise((ok, no) => {
      if (stop?.aborted) return no(FERMO());
      const x = new XMLHttpRequest(); x.open('PUT', url); stop?.addEventListener('abort', () => { no(FERMO()); x.abort(); });
      x.upload.onprogress = e => e.lengthComputable && avanza?.(e.loaded / e.total);
      x.onload = () => { if (x.status === 200 || x.status === 201) { try { ok(JSON.parse(x.responseText)); } catch { no(new Errore('incerto', '')); } } else no(x.status >= 500 ? new Errore('incerto', '') : traduci(new Response(x.responseText, { status: x.status })).then(no)); };
      x.onerror = x.onabort = x.ontimeout = () => no(new Errore('incerto', ''));
      x.send(blob);
    });
  }
  /* Con id sostituisce il contenuto del file esistente, senza id ne crea uno nuovo in `cartella`.
     A fine invio confronta l'impronta: il libro è salvo solo se su Drive c'è esattamente quello spedito. */
  async function invia(blob, { id, nome, cartella, mio, pagine, stop, riprova }, avanza) {
    /* L'impronta vuole il file intero in memoria: per quelli enormi ci si accontenta della dimensione. */
    const h = blob.size > 5e8 ? null : await sha(blob), giusto = f => h ? f.sha256Checksum === h : +f.size === blob.size, base = C.carica + '/files' + (id ? '/' + encodeURIComponent(id) : '') + '?uploadType=resumable&fields=' + encodeURIComponent(CAMPI);
    const arrivato = async () => { const l = id ? [await file(id)] : await cerca(`${q(cartella)} in parents and name = ${q(nome)} and trashed = false`); return l.find(giusto); };
    /* `riprova`: un invio di prima si è interrotto e il file potrebbe essere arrivato lo stesso. Prima di mandarne un altro si guarda. */
    if (riprova) { const f = await arrivato(); if (f) return { ...f, size: +f.size || 0, ver: versione(f) }; }
    for (let i = 0; ; i++) {
      try {
        const r = await chiama(base, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': tipoDi(nome), 'X-Upload-Content-Length': String(blob.size) }, body: JSON.stringify({ ...(id ? { name: nome } : { name: nome, parents: [cartella] }), mimeType: tipoDi(nome), ...segno(mio, pagine) }) }), dove = r.headers.get('Location');
        if (!dove) throw new Errore('google', 'Google Drive non ha accettato l’invio. Riprova tra poco.');
        let f = await spedisci(dove, blob, avanza, stop);
        if (!giusto(f)) f = await arrivato();
        if (!f) throw new Errore('incerto', '');
        return { ...f, size: +f.size || 0, ver: versione(f) };
      } catch (e) {
        if (e.tipo !== 'incerto') throw e;
        const f = await arrivato().catch(() => null);
        if (f) return { ...f, size: +f.size || 0, ver: versione(f) };
        if (i) throw new Errore('rete', 'L’invio non è riuscito. Le tue modifiche sono al sicuro qui: controlla la connessione e riprova.');
        await attendi(1200);
      }
    }
  }
  /* `mio`: il nome l'ha scelto l'utente e i nomi automatici non lo toccano. Il segno sta su Drive, così vale su tutti i dispositivi. */
  /* `pagine`: quante pagine ha un fumetto. In un CBR non si può sapere senza scaricarlo tutto. */
  const segno = (mio, pagine) => mio === undefined && !pagine ? {} : { appProperties: { ...(mio === undefined ? {} : { nome: mio ? 'mio' : null }), ...(pagine ? { pagine: String(pagine) } : {}) } };
  const ritocca = async (id, dati) => { const f = await (await chiama(`${C.api}/files/${id}?fields=${CAMPI}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify(dati) })).json(); return { ...f, size: +f.size || 0, ver: versione(f) }; };
  const rinomina = (id, nome, mio) => ritocca(id, { ...(nome ? { name: nome } : {}), ...segno(mio) });
  /* Quello che si sa del Kobo: `kobo` è la versione del file che sta sul lettore, `letto` da 0 a 100. Anche questi segni stanno su Drive. */
  const segnaKobo = (id, kobo, letto) => ritocca(id, { appProperties: { kobo: kobo || null, ...(letto === undefined && kobo ? {} : { letto: letto == null ? null : String(letto) }) } });
  /* Solo il cestino, mai l'eliminazione definitiva: Google tiene il file 30 giorni e si può rimettere. */
  const cestina = (id, si = true) => ritocca(id, { trashed: si });

  const versioni = async id => ((await (await chiama(`${C.api}/files/${id}/revisions?pageSize=200&fields=revisions(id,modifiedTime,size)`)).json()).revisions || []).reverse();
  const versioneVecchia = async (id, r) => (await chiama(`${C.api}/files/${id}/revisions/${encodeURIComponent(r)}?alt=media`)).blob();

  return { Errore, CARTELLA, collegato: () => !!ponte, chi: () => ponte?.chi || '', indirizzoValido, chiaveNuova, script, codice, leggiCodice, collega, scollega, cartelle, file, elenco, scarica, pezzo, archivio, invia, rinomina, segnaKobo, cestina, versioni, versioneVecchia, versione, sha, tipoDi };
})();
