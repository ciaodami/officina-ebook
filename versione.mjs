/* Aggiorna sw.js con l'elenco dei file dell'app e un'impronta del loro contenuto.
   Uso: node versione.mjs   (con --controlla dice solo se è da rifare) */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const file = ['index.html', 'stile.css', 'config.js', 'motore.js', 'drive.js', 'regole.js', 'fumetti.js', 'rar.js', 'kobo.js', 'app.js', 'libreria.js', 'importa.js', 'ponte.gs', 'manifest.webmanifest',
  ...['font', 'icone', 'lib'].flatMap(d => readdirSync(d).filter(f => !f.endsWith('.txt')).map(f => d + '/' + f))].sort();
const h = createHash('sha256'); for (const f of file) h.update(f).update(readFileSync(f));
const prima = readFileSync('sw.js', 'utf8');
const dopo = prima.replace(/const VERSIONE = '.*';/, `const VERSIONE = '${h.digest('hex').slice(0, 12)}';`)
  .replace(/const ELENCO = \[[\s\S]*?\];/, `const ELENCO = ${JSON.stringify(['./', ...file.filter(f => f !== 'index.html')])};`);
if (process.argv.includes('--controlla')) { if (prima !== dopo) { console.error('sw.js non è aggiornato: lancia node versione.mjs'); process.exit(1); } console.log('sw.js è aggiornato'); }
else { writeFileSync('sw.js', dopo); console.log(dopo.match(/VERSIONE = '(.*)'/)[1], file.length, 'file'); }
