# Officina ebook

App web per tenere in ordine i libri e i fumetti del Kobo su Google Drive: mostra la libreria della cartella «Rakuten Kobo», corregge titolo, autore, copertina e difetti di EPUB, PDF, CBR e CBZ, e salva il file al suo posto. Si apre nel browser del computer o dalla schermata Home dell'iPhone.

Non c'è un server: i libri passano solo tra il dispositivo e Google Drive.

## Collegare Google Drive (una volta sola, dal computer)

L'app usa un piccolo script (`ponte.gs`) che vive nell'account Google di chi la usa.

1. Apri l'app, premi «Collega Google Drive», poi «È la prima volta».
2. Con l'account Google del Kobo crea un [nuovo progetto Apps Script](https://script.google.com/create) e incolla lo script copiato dall'app.
3. Accanto a «Servizi» premi +, scegli «Drive API», aggiungila e salva.
4. «Esegui il deployment» > «Nuovo deployment» > «App web». Esegui come: te stesso. Chi può accedere: Chiunque.
5. Autorizza l'accesso e incolla nell'app l'URL che finisce con `/exec`.

Per l'iPhone: «Google Drive» > «Collega l'iPhone o un altro dispositivo», inquadra il codice QR con la fotocamera e segui i passi. L'app sulla Home ha una memoria separata da Safari: il codice va incollato una volta anche lì.

## Ordine, dati mancanti, nomi dei file

- **Autore** mette i libri in elenco sotto il loro autore. Il cognome usato per l'ordine è in grassetto: se è quello sbagliato («Di Luca **Danilo**»), nel libro nome e cognome sono scambiati.
- **Più autori** si scrivono come li legge il Kobo: «Pinco Pallino, Tizio Caio», e per l'ordine «Pallino, Pinco & Caio, Tizio». Nel libro finiscono in un solo `dc:creator`, il primo: il Kobo non guarda gli altri. I libri con gli autori in campi separati si trovano in «Da sistemare», «Autore», e si correggono salvandoli.
- **Pagine**: quelle dell'edizione a stampa se il libro le riporta, altrimenti una stima (una pagina ogni 1024 byte compressi di testo, come fa Adobe). Per i PDF sono quelle vere.
- **Da sistemare** conta i libri per tipo di problema: titolo, autore, doppioni, copertina, genere, editore, data, lingua, descrizione, nome del file. Aprendo un libro da un filtro si arriva al campo da riempire. Il filtro «Doppioni» mette vicine le copie dello stesso libro e permette di spostarle nel cestino di Drive (mai di eliminarle per sempre), con «Annulla». Lo stesso comando è in Controllo per ogni libro.
- **Sul Kobo**: Google Drive non sa quali libri il lettore ha già scaricato (la data «ultima visualizzazione» non cambia). Il segno si mette in due modi. Con «Ho sincronizzato», da qualunque dispositivo, si confermano i libri arrivati. Con «Leggi dal Kobo», dal computer e col cavo, l'app legge il registro del lettore (`.kobo/KoboReader.sqlite`, mai modificato) e sa quali libri ci sono davvero e a che punto è la lettura. Un libro corretto dopo la sincronizzazione risulta «Da riscaricare». Da qui i libri già sul Kobo si spostano nel cestino, uno per uno o insieme. I segni stanno su Drive, nelle proprietà private del file (`kobo`, `letto`), e valgono su tutti i dispositivi.
- **Nomi dei file** («Google Drive» > «Nomi dei file»): i file prendono il nome «Titolo - Autore». La prima volta l'app mostra l'elenco e chiede conferma, poi continua da sola a ogni aggiornamento e salvataggio. Restano fuori i libri con titolo o autore da correggere e quelli a cui il nome è stato dato a mano. «Rimetti i nomi di prima» annulla.

## Fumetti (CBR e CBZ)

- **Importarne molti**: «Aggiungi», oppure si trascinano i file o una cartella intera. L'app controlla ogni fumetto, propone il nome e manda tutto su Drive, due alla volta. Si può fermare e riprendere. Un fumetto solo si apre invece sul banco, come un libro.
- **Il nome conta**: nei fumetti il Kobo mostra come titolo il nome del file, e ignora i dati scritti dentro. L'app lo compone così: «Tex 012 - Il titolo». Se il file dice solo «012 - Il titolo», la serie si ricava dalla cartella, oppure si scrive una volta per tutti. I numeri prendono gli zeri davanti, così l'ordine alfabetico è quello giusto.
- **CBR o CBZ**: un CBR resta com'è. Diventa CBZ se è un RAR5 (molti lettori non lo aprono), se le pagine uscirebbero in disordine, se sono in WebP, AVIF o BMP, oppure se si cambiano copertina o dati: dentro un RAR non si può scrivere. Nella conversione le immagini restano identiche, byte per byte. Si può anche chiedere di convertirli tutti, o di ridurre le pagine più grandi dello schermo.
- **Limite di 100 file**: è quanto il Kobo prende dalla cartella. Oltre, l'app propone i primi che ci stanno. Tolti dalla cartella quelli già letti, si riaprono gli stessi file e quelli già importati risultano senza spunta (la memoria è del dispositivo).
- Non si aprono i fumetti con password, in più volumi, 7-Zip e TAR.

## Sicurezza

- Il codice di collegamento apre **tutto** il Google Drive dell'account, non solo la cartella dei libri. Non va mandato ad altri.
- Lo script contiene solo l'impronta della chiave. La chiave resta nella memoria del browser dei dispositivi collegati.
- Per togliere l'accesso a tutti i dispositivi: nel progetto Apps Script, «Esegui il deployment» > «Gestisci deployment» > «Archivia».

## File

| File | Cosa fa |
| --- | --- |
| `index.html`, `stile.css` | pagina e aspetto |
| `libreria.js` | libreria, collegamento, salvataggio, versioni precedenti |
| `regole.js` | nome dei file, dati mancanti, doppioni |
| `kobo.js` | registro del Kobo: lettore SQLite minimo e abbinamento con i file |
| `app.js` | banco di lavoro: dettagli, copertina, anteprima, controllo |
| `motore.js` | lettura e scrittura di EPUB e PDF |
| `fumetti.js`, `rar.js` | lettura di CBR e CBZ, scrittura dei CBZ; `rar.js` lavora a parte, in un Worker |
| `importa.js` | importazione di molti fumetti insieme |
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
