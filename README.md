# Officina ebook

App web per tenere in ordine i libri del Kobo su Google Drive: mostra la libreria della cartella «Rakuten Kobo», corregge titolo, autore, copertina e difetti di EPUB e PDF, e salva il libro al suo posto. Si apre nel browser del computer o dalla schermata Home dell'iPhone.

Non c'è un server: i libri passano solo tra il dispositivo e Google Drive.

## Collegare Google Drive (una volta sola, dal computer)

L'app usa un piccolo script (`ponte.gs`) che vive nell'account Google di chi la usa.

1. Apri l'app, premi «Collega Google Drive», poi «È la prima volta».
2. Con l'account Google del Kobo crea un [nuovo progetto Apps Script](https://script.google.com/create) e incolla lo script copiato dall'app.
3. Accanto a «Servizi» premi +, scegli «Drive API», aggiungila e salva.
4. «Esegui il deployment» > «Nuovo deployment» > «App web». Esegui come: te stesso. Chi può accedere: Chiunque.
5. Autorizza l'accesso e incolla nell'app l'URL che finisce con `/exec`.

Per l'iPhone: «Google Drive» > «Collega l'iPhone o un altro dispositivo», inquadra il codice QR con la fotocamera e segui i passi. L'app sulla Home ha una memoria separata da Safari: il codice va incollato una volta anche lì.

### Sicurezza

- Il codice di collegamento apre **tutto** il Google Drive dell'account, non solo la cartella dei libri. Non va mandato ad altri.
- Lo script contiene solo l'impronta della chiave. La chiave resta nella memoria del browser dei dispositivi collegati.
- Per togliere l'accesso a tutti i dispositivi: nel progetto Apps Script, «Esegui il deployment» > «Gestisci deployment» > «Archivia».

## File

| File | Cosa fa |
| --- | --- |
| `index.html`, `stile.css` | pagina e aspetto |
| `libreria.js` | libreria, collegamento, salvataggio, versioni precedenti |
| `app.js` | banco di lavoro: dettagli, copertina, anteprima, controllo |
| `motore.js` | lettura e scrittura di EPUB e PDF |
| `drive.js` | Google Drive |
| `ponte.gs` | script da incollare in Google Apps Script |
| `config.js` | indirizzi di Google |
| `sw.js`, `manifest.webmanifest`, `icone/` | uso senza rete e installazione |
| `lib/`, `font/` | librerie e caratteri, con le licenze |

## Pubblicare una modifica

```
node versione.mjs
git commit -am "..."
git push
```

`versione.mjs` aggiorna l'elenco dei file in `sw.js`: senza questo passaggio chi ha già l'app non riceve la modifica. `node versione.mjs --controlla` verifica soltanto.

Il sito è statico e usa solo percorsi relativi: va bene qualunque hosting HTTPS, per esempio GitHub Pages.
