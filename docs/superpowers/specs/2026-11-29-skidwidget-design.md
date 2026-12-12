# Skidwidget – design

Datum: 2026-11-29

## Syfte
En widget på hemskärmen (Android först, iPhone senare) där man snabbt ser kommande lopp i längdskidor och skidskytte: **när de startar**, **vilka svenskar som åker** och **var man kan se loppet**. Den är för personligt bruk till att börja med. Den ska spara in att man går in på FIS, IBU och tv-tablåer var för sig.

## Mål
- Visa de närmaste loppen (idag först, sedan kommande dagar) med starttid i svensk tid.
- Visa svenska deltagare per lopp när startlistan finns, annars "startlista ej klar".
- Visa tv-kanal och/eller streamingtjänst per lopp.
- Fungera utan att man öppnar appen: widgeten uppdateras själv.
- Samma data ska senare kunna visas i en iPhone-widget utan att man bygger om backend.

## Icke-mål
- Resultat, liveresultat eller mellantider.
- Notiser och push (kan komma senare).
- Andra länder än Sverige, andra sporter.
- Publicering i Google Play och App Store. Appen installeras med sidladdning/debug-build.

## Anti-mål (blir ett misslyckande även om det tekniskt fungerar)
- Fel starttid, till exempel ett tidszonsfel. Då är widgeten värre än ingen widget.
- Fel tv-kanal som visas som säker. Är kanalen okänd ska det stå "okänd", inte en gissning.
- En widget som tyst slutar uppdateras. Gammal data ska märkas med "senast uppdaterad".

## Avgränsning (mitt beslut, går att ändra)
- **Tävlingar:** världscupen (inklusive Tour de Ski) samt VM/OS i längd och skidskytte, för både damer och herrar. IBU-cupen, Scandinavian Cup och Svenska cupen ingår inte.
- **Tidsfönster:** idag plus 7 dagar framåt.
- **Svenskar:** åkare med nation SWE i startlistan. Stafetter visas som "Sverige" med de svenska åkarna listade när laguppställningen finns.

## Lösning (vald: alternativ 1)

### Arkitektur
```
[FIS fis-ski.com]  ─┐
[IBU biathlonresults]├─> Backend (Vercel, schemalagd hämtning) ─> /api/races (JSON) ─┬─> Android-widget (Kotlin, Jetpack Glance)
[tv-regler (config)] ┘                                                               └─> iPhone: Scriptable-skript (senare)
```

### Backend
- Ligger på Vercel och använder TypeScript.
- Ett schemalagt jobb hämtar kalender och startlistor från FIS (och IBU när det är löst), ungefär varje timme på tävlingsdagar och några gånger per dygn annars. Det slår ihop allt till en normaliserad lista och sparar den (Vercel Blob eller KV).
- **Schemaläggning (mitt beslut):** GitHub Actions cron anropar en skyddad hämtnings-endpoint (hemlig token i header), eftersom Vercels gratisplan bara kör cron en gång per dygn. Ingen betald plan behövs.
- `GET /api/races` returnerar den sparade listan direkt och väntar aldrig på källorna.
- Dataformat per lopp:
  ```json
  {
    "id": "fis-2027-xxxx",
    "sport": "langd" | "skidskytte",
    "serie": "Världscupen",
    "ort": "Ruka", "land": "FIN",
    "gren": "10 km fri stil", "klass": "Damer",
    "start": "2026-11-29T10:00:00Z",
    "svenskar": [{"namn": "Frida Karlsson", "startnr": 23}],
    "startlistaKlar": true,
    "tv": [{"kanal": "SVT2", "stream": "SVT Play"}] | null,
    "tvSakerhet": "bekraftad" | "trolig" | null,
    "kalla": "https://..."
  }
  ```
  Tider lagras i UTC och visas i Europe/Stockholm i klienterna.
- `GET /api/races` innehåller också `uppdaterad` (tidsstämpel) och `fel` per källa om en hämtning misslyckats.

### Datakällor och risker
- **IBU (skidskytte):** biathlonresults.com har ett JSON-gränssnitt. Säsongslistan svarar fritt, men `Events` svarade 401 vid test 2026-11-29.
  **Beslut: version 1 = endast längd.** Skidskytte undersöks parallellt som ett eget, tidsbegränsat spår: utred hur åtkomst fungerar (öppna alternativ först, t.ex. andra endpoints, officiella kalenderflöden; därefter hur sajtens webbklient hämtar data). Rapportera fynd och risk till användaren innan en lösning byggs in. Datamodell och widget är redan förberedda för `sport: "skidskytte"`, så tillägget ska bara kräva en ny källmodul. Android- och FIS-arbetet väntar inte på detta spår.
- **FIS (längd):** inget officiellt gränssnitt. Kalender och startlistor läses från fis-ski.com-sidornas HTML (svarar 200). Parsern ska vara isolerad och ha tester mot sparade exempelsidor, så att det är lätt att laga den när FIS ändrar sajten.
- **Tv:** ingen öppen källa. En regelfil i repot mappar serie/sport till kanal (t.ex. "Världscupen längd → kanal X, stream Y") och kan ha undantag per lopp. Användaren eller Claude fyller i regelfilen inför säsongen. Utan matchande regel blir `tv` null och widgeten visar "Okänd kanal".
  **Säkerhet (mitt beslut):** en serieregel ger `tvSakerhet: "trolig"` och widgeten visar "trol." efter kanalen. Ett undantag för ett enskilt lopp, kontrollerat mot tablå, ger `"bekraftad"`. Att fylla i regelfilen för säsongen 2026/27 (med källa angiven per regel, t.ex. kanalernas egna pressmeddelanden/tablåer) ingår i bygget.

### Android-widget
- En Kotlin-app med Jetpack Glance och en widget i två storlekar: liten (nästa lopp) och stor (lista över de närmaste loppen grupperade per dag).
- Varje rad visar: tid · sportikon · ort, gren, klass · svenskar (förkortat om de är många) · kanal.
- Ett tryck på widgeten öppnar en enkel skärm i appen med hela listan och alla svenskar per lopp.
- Uppdatering via WorkManager ungefär var 30:e minut, plus en manuell uppdateringsknapp. Den senaste datan cachas lokalt så att widgeten visar något även offline, tillsammans med "senast uppdaterad".
- Följer systemets mörka och ljusa läge.

### iPhone (senare)
- Ett Scriptable-skript som läser `/api/races` och ritar motsvarande widget. Inga ändringar i backend.
- **Utformning (mitt beslut, 2026-11-30):**
  - En enda fil, `iphone/skidwidget.js`, som klistras in i Scriptable.
  - Liten storlek visar nästa lopp, som den lilla Android-widgeten.
  - Mellanstor visar de tre närmaste loppen.
  - Stor visar listan per dag, som den stora Android-widgeten.
  - Texterna följer samma regler som på Android: "Tid ej klar", "Okänd kanal", " trol.", "Startlista ej klar", "Uppdaterad …" och varningsfärg efter 6 h eller vid fel.
  - Senaste svaret sparas lokalt i Scriptable och används när hämtningen misslyckas.
  - Widgeten ber iOS om ny ritning efter 30 minuter. iOS bestämmer själv när det faktiskt sker.
  - Följer mörkt och ljust läge.
  - Formateringen är rena funktioner som testas i Node med `node --test` och en låtsas-version av Scriptables API.

## Övervägda alternativ
1. **Egen backend + egen Android-widget (Kotlin) + Scriptable på iPhone.** Valt. Ger full kontroll över utseendet, och iPhone-stödet kräver ingen Mac.
2. **KWGT + Scriptable.** Snabbast att komma igång, men KWGT är klumpigt för listor och har begränsad layout.
3. **Flutter.** Widgetdelen måste ändå skrivas natively per plattform, och iPhone kräver fortfarande en Mac. Det är en omväg.

## Lämnas till byggaren
- Exakt schema för hämtningar och val av lagring (Blob eller KV).
- Paketnamn, ikon och visuella detaljer inom ramarna ovan.
- Hur många rader som får plats i den stora widgeten.
