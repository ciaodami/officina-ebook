/* Ponte tra Officina ebook e il tuo Google Drive.
   Vive nel tuo account Google e fa una cosa sola: a chi presenta la chiave giusta
   consegna un permesso temporaneo per usare il tuo Drive.
   Qui c'è solo l'impronta della chiave: la chiave vera resta sui tuoi dispositivi.
   Per togliere l'accesso a tutti: Esegui il deployment > Gestisci deployment > Archivia. */

const IMPRONTA = '__IMPRONTA__';

function doPost(e) {
  let chiave = '';
  try { chiave = String(JSON.parse(e.postData.contents).chiave || ''); } catch (errore) {}
  const impronta = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, chiave, Utilities.Charset.UTF_8)
    .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
  const risposta = chiave && impronta === IMPRONTA ? { permesso: ScriptApp.getOAuthToken() } : { errore: 'chiave' };
  return ContentService.createTextOutput(JSON.stringify(risposta)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput('Officina ebook: il ponte è attivo.');
}

/* Non viene mai eseguita: serve a Google per capire che lo script usa Drive. */
function permessi_() { DriveApp.createFile('officina', 'officina'); }
