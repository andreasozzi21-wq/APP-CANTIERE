COPIA DI SVILUPPO - REVISIONE SICUREZZA (27/12/2026)
Questa cartella è una copia separata della versione 0.1.1.1. La versione originale non è stata modificata.
Intervento applicato: validazione strutturale e limiti di dimensione al ripristino dei backup JSON; controllo di identificatori e colori prima di accettare dati importati; in caso di rifiuto, i dati correnti restano invariati. Aggiornato l'identificativo della cache del service worker per evitare di riutilizzare la cache della versione originale.
Stato: correzioni iniziali applicate, revisione e collaudo funzionale completi ancora necessari prima di qualsiasi pubblicazione.

APP CANTIERE 0.1.1.1 - periodo complessivo nel cartellino lavoro

CONTENUTO
- Calendario mensile con periodi dei lavori e impegni
- Schede lavori con attività giornaliere e attività extra commessa in griglia, entrambe spuntabili e con data di inizio e fine; attività extra commessa con note modificabili in popup a tutto schermo
- Spostamento manuale delle attività con conservazione della data originaria
- Impegni con categorie e colori modificabili
- Note collegate ai lavori
- Icone 3D coordinate per Calendario, Lavori e Impostazioni
- Salvataggio locale tramite IndexedDB
- Esportazione/importazione backup JSON
- Service worker per cache offline

COME PROVARLA
1. Estrai la cartella.
2. Per provarla correttamente serve servirla da un indirizzo HTTPS oppure da localhost (non aprire semplicemente index.html con doppio clic).
3. Per esempio, da un computer con Python installato, apri il terminale nella cartella ed esegui:
   python -m http.server 8000
4. Apri http://localhost:8000 nel browser dello stesso computer.

NOTA IMPORTANTE
Questa è una prima base prototipale, non ancora pubblicata su Internet e quindi non ancora installabile direttamente su iPhone da un link. Per l'installazione iPhone servirà pubblicarla su hosting HTTPS. La sincronizzazione NAS non è ancora implementata.

Versione 0.0.0.42: pulsante Modifica lavoro spostato nell’intestazione della scheda, a destra del titolo, per risparmiare spazio verticale.

Versione 0.0.0.53: avvicinato verso l’intestazione il blocco dei campi Attività, Data, Note e contrassegni Acquisti/Extra nel popup attività, senza modificare dimensioni o stile dei controlli.

Versione 0.0.0.62: riportati nella testata della scheda lavoro i segnalatori ACQUISTI ed EXTRA, con identici simboli, font, ordine e criteri di visualizzazione già usati nelle schede progetto.

Versione 0.0.0.63: uniformata la gestione delle attività giornaliere a quella delle attività extra commessa: apertura del popup, modifica abilitata, data, note, contrassegni ACQUISTI/EXTRA, salvataggio ed eliminazione. Mantenuti anche i comandi preesistenti di completamento e spostamento; i segnalatori della scheda lavoro considerano entrambe le tipologie di attività non completate.

Versione 0.0.0.64: rimosso il pulsante SPOSTA dalle attività giornaliere per semplificare le righe e recuperare spazio; la data prevista resta modificabile dal popup dell’attività.

Versione 0.0.0.65: i segnalatori ACQUISTI ed EXTRA restano sempre visibili nelle schermate generale e scheda lavoro; sono neri quando non selezionati e rossi quando almeno un'attività non completata presenta il relativo contrassegno. I pulsanti nel popup mantengono il comportamento e la grafica già presenti: nero inattivo, rosso attivo.

Versione 0.0.0.66: stabilizzata la disposizione dell’intestazione delle schede lavoro: titolo e segnalatori ACQUISTI/EXTRA restano sulla stessa riga in tutti i blocchi; il titolo si adatta allo spazio disponibile senza spostare i segnalatori.

Versione 0.0.0.76: spostato l'accesso NOTE dalla barra inferiore alla barra blu, con icona grafica di quaderno; mantenuti CALENDARIO e LAVORI nella barra inferiore. L'accesso NOTE apre la schermata esistente e segnala visivamente quando è selezionato. Nessuna modifica alla gestione o ai dati delle note.

Versione 0.0.0.77: spostato l'accesso LAVORI nella barra blu con un pulsante quadrato coordinato a NOTE e IMPOSTAZIONI, con dicitura WORK; rimane CALENDARIO nella barra inferiore. Invariata la funzione di apertura della schermata Lavori.

Versione 0.0.0.85: rimosso l’effetto barrato e il colore sbiadito dal testo delle attività completate; descrizioni e informazioni restano leggibili. Invariati checkbox, spunta, colori e disposizione dei cartellini. Aggiornata la cache offline.

Versione 0.0.0.89: rimossi dalla scheda lavoro i campi di inserimento rapido e la selezione data in linea. I pulsanti Aggiungi sono stati posizionati accanto alle rispettive intestazioni; nome, data prevista e note vengono inseriti tramite popup dedicato. Mantenute le funzioni di creazione, apertura e modifica delle attività. Cache offline aggiornata.


Versione 0.0.0.89: popup di inserimento attività ampliato alle dimensioni del popup Nuovo lavoro; selezione data con calendario personalizzato identico a quello usato nell’inserimento lavori; nessuna selezione tipologia o colore.


Versione 0.0.0.89: inserimento e modifica delle attività giornaliere ed EXTRA con data di inizio e data di fine. Le attività possono coprire più giorni; viene mantenuta la data iniziale nel campo storico date per compatibilità e ordinamento. È impedito il salvataggio se la data fine precede la data inizio. Le attività già presenti vengono mostrate con la stessa data come inizio e fine, se non avevano un intervallo registrato.

Versione 0.0.0.90: aggiunta nel popup di creazione delle attività giornaliere e delle attività extra commessa la scelta immediata dei contrassegni ACQUISTI ed EXTRA, con gli stessi pulsanti e lo stesso comportamento grafico del popup di modifica. I contrassegni selezionati vengono salvati insieme all'attività.

Versione 0.0.0.92: nelle attività giornaliere e nelle attività extra commessa già create, la modifica avviene su una copia temporanea; ANNULLA chiude senza salvare, SALVA registra le modifiche e chiude. Anche i contrassegni ACQUISTI ed EXTRA vengono salvati solo premendo SALVA.


Versione 0.0.0.94: estesa a tutti i pulsanti dell’app la texture tridimensionale per i controlli attivi; i pulsanti disabilitati restano piatti. Mantenuti colori, dimensioni, posizioni, funzioni e indicatori di selezione. Cache offline aggiornata.


Versione 0.0.0.95: allineate le colonne delle singole settimane alle colonne della griglia principale del calendario tramite CSS subgrid, dove supportato. Obiettivo: mantenere continue e allineate le linee verticali tra settimane consecutive. Layout, dimensioni, colori, intestazioni, spaziature e contenuti del calendario invariati. Cache offline aggiornata.

Versione 0.0.0.96: assegnazione delle righe dei lavori una sola volta sull’intero calendario visualizzato, in ordine di data d’inizio. I lavori sovrapposti mantengono la stessa riga in tutte le settimane; una riga può essere riutilizzata dal giorno successivo alla fine del lavoro. Le barre coprono in modo continuo tutto l’intervallo di date, senza essere interrotte nei singoli giorni non lavorativi. Cache offline aggiornata.


Versione 0.0.0.97: corretta esclusivamente la disposizione verticale introdotta nella versione 0.0.0.96. I lavori mantengono una riga stabile per tutta la loro durata e possono riutilizzare una riga dopo la fine del lavoro precedente. Ripristinata integralmente la regola precedente di interruzione visiva nei sabati, nelle domeniche e nelle festività nazionali; i tratti restano continui sui giorni lavorativi consecutivi. Nessun altro comportamento o elemento grafico modificato. Cache offline aggiornata.


Versione 0.0.0.98: aggiunto un popup richiamabile dal titolo del mese nel calendario per selezionare direttamente mese e anno, con frecce di scorrimento e inserimento manuale. Confermando con OK il calendario si sposta al periodo scelto. Mantenute le frecce di navigazione esistenti, il pulsante Oggi e tutte le altre caratteristiche e strutture dell’app. Cache offline aggiornata.


Versione 0.1.0.1: nel popup di selezione mese e anno sono state nascoste esclusivamente le frecce native interne al campo numerico dell’anno. Restano visibili e funzionanti le frecce laterali personalizzate per scorrere gli anni. Nessuna modifica alla struttura, alla grafica o alle altre funzioni dell’app. Cache offline aggiornata.

FASE 6 - Popup riepilogativo giornaliero: cliccando su un giorno si apre il riepilogo di lavori, attività giornaliere, attività extra e impegni; AGGIUNGI LAVORO apre il modulo esistente con le date precompilate sul giorno selezionato.


Versione 0.1.0.1: migliorata esclusivamente la presentazione delle voci nel popup riepilogativo giornaliero. Le righe mostrano il prefisso del tipo lavoro (P.V, MEET, OFFERT., FERIE) insieme al nome; sfondo trasparente coordinato al colore della banda calendario.


Versione 0.1.0.2: il pulsante OGGI riporta il calendario al mese e all’anno correnti e apre direttamente il riepilogo della giornata odierna con un solo clic. La data viene calcolata secondo il calendario locale. Nessun’altra funzione o elemento grafico modificato. Cache offline aggiornata.


Versione 0.1.0.3: aggiunto nell’angolo superiore destro di ogni cartellino lavoro un segnalibro con lo stesso colore assegnato al lavoro nel calendario (per FERIE usa il rosso dedicato). Il segnalibro è sovrapposto al cartellino e non modifica la disposizione o le dimensioni degli elementi esistenti. Cache offline aggiornata.

Versione 0.1.0.4: le attività giornaliere e le attività extra commessa programmate fuori dalle date del lavoro generano automaticamente una linea aggiuntiva nel calendario, nelle rispettive date o intervalli. La linea riprende colore e tipologia del lavoro originale e consente di aprire la relativa scheda. Le date del lavoro principale e le linee già presenti restano invariate. Cache offline aggiornata.


Versione 0.1.0.5: corretto il disegno delle attività fuori dal periodo del lavoro. Le attività dello stesso lavoro sono aggregate in una sola linea per giorno, anche quando più attività coincidono; gli intervalli consecutivi sono uniti. Le linee rispettano le interruzioni nei giorni non lavorativi, salvo una data singola esplicitamente impostata su un giorno non lavorativo. Lavori e linee attività condividono un'assegnazione globale delle corsie, mantenendo la stessa posizione verticale tra settimane. Nessuna modifica alle date del lavoro o al layout generale. Cache offline aggiornata.


Versione 0.1.0.7: aggiunto su ogni cartellino lavoro un pulsante cestino rosso per eliminare il lavoro direttamente dalla visualizzazione Lavori, senza aprire la scheda; richiesta conferma prima dell’eliminazione. Ridisegnato il segnalibro come piccolo spicchio triangolare nell’angolo superiore destro, mantenendo il colore del lavoro. Nessuna modifica alle altre funzioni o al layout dei contenuti. Cache offline aggiornata.


Versione 0.1.0.8: riorganizzata esclusivamente la grafica dei cartellini lavoro. Rimossa la descrizione per recuperare spazio; spostati i contrassegni ACQUISTI ed EXTRA e il pulsante cestino sotto le date, con tre elementi di uguale larghezza, altezza maggiorata e stile uniforme. Abbassata la barra di avanzamento delle attività completate. Nessuna modifica alle funzioni. Cache offline aggiornata.


Versione 0.1.0.9: rifinito esclusivamente il segnalibro colorato dei cartellini lavoro. Lo spicchio nell’angolo superiore destro segue ora l’arrotondamento del bordo del cartellino, in continuità con gli altri angoli. Nessuna modifica alle funzioni o agli altri elementi grafici. Cache offline aggiornata.


Versione 0.1.1.0: ogni lavoro può avere fino a sei intervalli di date (un intervallo principale e cinque aggiuntivi), selezionabili con gli stessi calendari personalizzati. Tutti gli intervalli appartengono a un unico lavoro e a un'unica scheda/cartellino. Nel calendario ogni intervallo viene disegnato nella stessa corsia assegnata al lavoro, con interruzioni nei sabati, nelle domeniche e nelle festività nazionali. Il riepilogo giornaliero riconosce il lavoro in ciascun intervallo; le attività fuori dagli intervalli continuano a essere mostrate come estensioni. I lavori già presenti senza intervalli aggiuntivi restano compatibili. Cache offline aggiornata.

Versione 0.1.1.1: nel cartellino del lavoro viene mostrato un unico periodo complessivo, dalla prima data di inizio all’ultima data di fine tra gli intervalli configurati. I singoli intervalli restano invariati nel calendario e nella scheda di dettaglio. Cache offline aggiornata.

REVISIONE SICUREZZA v5 (copia di sviluppo, versione funzionale interna 0.1.1.1)
- Rafforzata la validazione dei backup: date reali (non solo formato), intervalli coerenti, orari validi, campi booleani e timestamp di completamento.
- I colori usati negli stili del calendario vengono normalizzati tramite safeColor prima di essere inseriti nell'HTML.
- La lettura IndexedDB attende il completamento della transazione e chiude la connessione.
- Le scritture IndexedDB sono serializzate in coda: evita gare tra salvataggi ravvicinati e mantiene l’ultimo stato confermato in caso di errore.
- Prima di importare un backup viene richiesta conferma esplicita della sostituzione dei dati correnti; la revoca dell’URL di download è ritardata per migliorare la compatibilità dei browser.
- Aggiunta una funzione di copia dati con fallback JSON per browser privi di structuredClone.
- Aggiornato l'identificativo cache del service worker per distribuire le risorse revisionate senza riutilizzare la cache precedente.
- Test automatici: sintassi app.js/sw.js; backup valido accettato; tipologia malevola, data impossibile, flag non booleano e intervallo invertito rifiutati; escaping HTML; simulazione installazione/attivazione/cache offline e isolamento dello scope del service worker; parsing CSS senza errori; manifest e dimensioni icone coerenti.
- Limite noto: non è disponibile un backup storico reale da usare per certificare la migrazione; non è stato completato un collaudo browser end-to-end né su dispositivi fisici.

VERSIONE IBRIDA 1 (28/12/2026): funzionalità 0.1.1.1 + protezioni della copia revisione sicurezza.
- Ripristinati: apertura del popup dopo la creazione di un'attività, ordine delle corsie nel calendario, salvataggio di riserva in localStorage.
- Corretto: ID senza crypto.randomUUID rifiutati dai controlli; dati salvati non validi non vengono più sovrascritti.
- Aggiornata la cache offline; rimosse solo le vecchie cache di questa app.

VERSIONE IPHONE: aggiunte icone 180/192/512, tag per la schermata Home iOS e aggiornata la cache offline. Pubblicare tutti i file su hosting HTTPS.
