# Spike: datakälla för skidskytte (IBU VC + VM 2026/27)

Datum: 2026-11-29. Endast undersökning, ingen produktkod. Ca 22 anrop mot sportapi (sekventiellt, 1 s paus) plus nedladdning av sajternas publika HTML/JS.

## TL;DR

- **Det finns en öppen väg:** IBU:s egen publika sajt biathlonworld.com hämtar sin data från värden **`bw.biathlonresults.com`**, och där svarar sportapi med 200 **utan nyckel** för `Events`, `Competitions` och `Results`.
- `www.`/`api.biathlonresults.com` (datacentret) kräver nyckel för nästan allt (401), men det behövs inte.
- Allt vi behöver finns: tävlingslista med start i UTC + UTC-offset, startlistor med `Nat` + `Bib`, och stafettlag (rader per sträcka med `Leg`).
- **TV-kanal finns inte** i någon IBU-källa. Den får komma från samma källa som för längdskidor (tablå/manuell mappning).
- Rekommendation: använd `bw.biathlonresults.com/modules/sportapi/api/` utan nyckel, med låg frekvens och cache. Uppskattad insats för TS-modulen: **cirka 0,5–1 dag**.

## 1. Probe av sportapi utan inloggningsuppgifter

Bas-URL: `https://<host>/modules/sportapi/api/`. Vanlig webbläsar-User-Agent, inga andra headers.

| Endpoint | www.biathlonresults.com | bw.biathlonresults.com |
|---|---|---|
| `Seasons` | 200 (känt sedan tidigare) | – |
| `Events?SeasonId=2627` / `&Level=1` | **401** | **200** |
| `Events?SeasonId=2526&Level=1` | 401 | – |
| `Cups?SeasonId=2627` | 401 | – |
| `Competitions?EventId=…` | 401 | **200** |
| `Results?RaceId=…` | 401 | **200** |
| `StartList?RaceId=…` (äldre endpoint, används inte av webbklienten) | **200** | – |
| `SessionInfo?RaceId=…` | 200 (live-session, ointressant) | – |
| `CISBios`, `Athletes`, `Reports`, `MedalResults` | 401 | – (ej testat) |

Observationer:
- `StartList` på www-värden är öppen. För ett okänt RaceId svarar den 200 med ett tomt skelett (`StartTime: "0001-01-01T00:00:00"`, `Results: []`), alltså ingen 404.
- På `bw.`-värden fungerar hela kedjan Events → Competitions → Results utan nyckel. Det är just den värden som biathlonworld.com:s JS-bundle använder (`C="https://bw.biathlonresults.com/modules/sportapi/api/"`). Requesten skickas utan apikey-header (en `clientId`-header skickas bara om en simulator-miljövariabel är satt, och den är inte satt i produktion).
- Ingen `robots.txt` på `bw.biathlonresults.com` (404).

## 2. Officiella öppna flöden

- **iCal/webcal:** inga hittades på biathlonworld.com/calendar (inga `.ics`- eller `webcal`-länkar).
- **biathlonworld.com/calendar** är en Next.js-sida. `__NEXT_DATA__` innehåller `eventInitialState.events` (alla 11 VC/VM-veckor) och `competitionsInitialState`, men bara för den aktuella veckan. `?EventId=` ignoreras vid serverrendering. Klienten hämtar övriga veckor från `bw.biathlonresults.com` (se ovan). HTML-skrapning är alltså ett sämre alternativ till samma data.
- Venue-info (ticketing m.m.) kommer från Contentful via GraphQL och behövs inte.

## 3. Hur datacentret (www.biathlonresults.com) autentiserar

Beskrivet för att du ska kunna fatta ett informerat beslut. Nyckeln återges inte här och har inte använts.

- SPA:n (Aurelia, `app~d0ae3f07…chunk.js`) sätter en statisk GUID som `window.ApiKey` i klientkoden. En HTTP-interceptor lägger sedan till headern **`apikey: <GUID>`** på alla GET- och POST-anrop.
- Dessutom skickas query-parametern `RT=<sexsiffrigt tal>`, som är hårdkodad i samma bundle.
- Det är alltså ingen inloggning, bara en delad klientnyckel i publik JS. Den kan roteras när som helst, och att använda den utanför deras klient är att kringgå en avsiktlig spärr. **Avrådes**, särskilt som `bw.`-värden ger samma data utan nyckel.

## 4. Verifierad data via rekommenderad väg

### 4a. Tävlingsveckor (säsong 2627, nivå 1 = VC/VM)

`GET https://bw.biathlonresults.com/modules/sportapi/api/Events?SeasonId=2627&Level=1`

Ger 11 veckor: `BT2627SWRLCP01`…`CP10` och VM `BT2627SWRLCH__` (Otepää, 7–22 feb 2027). Östersund är `CP09` (8 mars 2027).

```json
{ "EventId": "BT2627SWRLCP02", "StartDate": "2026-11-30T12:00:00Z", "EndDate": "2026-12-06T12:00:00Z",
  "Description": "LaVita IBU World Cup Biathlon", "ShortDescription": "Hochfilzen", "Organizer": "Hochfilzen",
  "Nat": "AUT", "EventClassificationId": "BTSWRLCP", "Level": 1, "UTCOffset": 1 }
```

### 4b. Lopp per vecka

`GET .../Competitions?EventId=BT2627SWRLCH__`

```json
{ "RaceId": "BT2627SWRLCH__SMSP", "km": "10", "catId": "SM", "DisciplineId": "SP",
  "StatusId": 1, "StatusText": "Scheduled", "StartTime": "2027-02-12T15:30:00Z",
  "Description": "Men's 10km Sprint", "Location": "...", "NrLegs": 0, "LocalUTCOffset": 2, "RSC": "..." }
```

- `StartTime` är UTC (suffix `Z`). Lokal tid får du via `LocalUTCOffset` (per lopp) eller `SportEvt.UTCOffset`/`Event.UTCOffset` (per vecka).
- Förslag på mappning:

| Fält | Värden |
|---|---|
| `catId` | `SM` = herrar, `SW` = damer, `MX` = mixed |
| `DisciplineId` | `SP` sprint, `PU` jaktstart, `IN` distans (individuell), `MS` masstart, `RL` stafett, `SR` singelmixed |
| `EventClassificationId` | `BTSWRLCP` = Världscupen, `BTSWRLCH` = VM |

### 4c. Startlista / resultat

`GET .../Results?RaceId=BT2627SWRLCP01SWSP`

```json
{ "RaceId": "...", "IsStartList": false, "IsResult": true,
  "Competition": { "StartTime": "2026-11-29T15:15:00Z", "...": "..." },
  "SportEvt": { "ShortDescription": "Kontiolahti", "Nat": "FIN", "UTCOffset": 2, "...": "..." },
  "Results": [ { "Bib": "42", "Name": "OEBERG Elvira", "Nat": "SWE", "Rank": "1", "Leg": null,
                 "IBUId": "BTSWE22602199901" } ] }
```

- Ett kommande lopp utan publicerad startlista (t.ex. `BT2627SWRLCP02SWSP`) ger `Results: []`, `IsStartList: false`.
- Förslag: `startlistaKlar = Results.length > 0`. Tolkningen av `IsStartList: true` för ett publicerat men ej startat lopp kunde **inte** verifieras idag, eftersom inget sådant lopp fanns. Kontrollera det dagen före Hochfilzen (startlistor brukar publiceras eftermiddagen före).
- Namn kommer i formatet `EFTERNAMN Förnamn` med translitterering (`OEBERG` = Öberg). Det behövs en liten mappning eller titlecase, och eventuellt ö-återställning för svenskar via IBUId-lista.

### 4d. Stafett-lag (verifierat på mixedstafetten i Kontiolahti, `…CP01MXRL`, via `StartList`-endpointen)

En rad per lag med `Leg: 0` och lagnamn, följd av en rad per sträcka (`Leg` 1–4) med samma `Bib`:

```json
{ "Bib": "3", "Name": "SWEDEN",                 "Nat": "SWE", "Leg": 0 }
{ "Bib": "3", "Name": "OEBERG Elvira",          "Nat": "SWE", "Leg": 1 }
{ "Bib": "3", "Name": "HEIJDENBERG Anna-Karin", "Nat": "SWE", "Leg": 2 }
{ "Bib": "3", "Name": "NELIN Jesper",           "Nat": "SWE", "Leg": 3 }
{ "Bib": "3", "Name": "BRANDT Viktor",          "Nat": "SWE", "Leg": 4 }
```

Startnummer i widgeten kan visas som `"3-1"`, `"3-2"` osv., eller bara `"3"`. `Results` på `bw.`-värden använder samma radmodell (webbklienten filtrerar på `Leg` 1–4).

### 4e. Tidszon: en varning

I den äldre `StartList`-endpointen för herrsprinten i Kontiolahti hade första startande `StartTime: "2026-11-29T12:00:30Z"` men `StartInfo: "13:00:30"`. Kontiolahti ligger på UTC+2, så `StartInfo` verkar vara CET och inte lokal tid.

- **Använd `StartTime` (UTC) och ignorera `StartInfo`.**
- Jämför de första veckorna mot SVT:s eller IBU:s tablå för att bekräfta att `StartTime` verkligen är UTC.
- Samma endpoint gav `LocalUTCOffset: 0`, medan `bw`/`Competitions` gav `2`. Lita på `bw`-värdet.

## 5. Stabilitet och risk

- **Format:** samma API (Events/Competitions/Results med samma RaceId-schema) har funnits i många säsonger och används av flera open source-projekt. Fältformatet är stabilt.
- **Värden:** `bw.biathlonresults.com` är odokumenterad. IBU kan när som helst lägga nyckel- eller Origin-krav på den, som de redan har gjort på `www.`. Medelhög risk över flera säsonger, låg risk inom en säsong.
- **Fallback:**
  1. RaceId går att förutsäga (`BT{säsong}SWRL{CP01..CP10|CH__}{SM|SW|MX}{SP|PU|IN|MS|RL|SR}`), och den öppna `StartList`-endpointen på `www.` svarar på dem.
  2. Skrapa `__NEXT_DATA__` på biathlonworld.com/calendar.
- **Last:** widgeten behöver bara ett par anrop per dag (Events en gång per vecka, Competitions för innevarande och nästa vecka, Results för lopp inom 48 h). Cacha i appen.

## 6. Användarvillkor

- IBU:s Terms (biathlonworld.com/termsofuse, gäller "IBU Platforms"):
  - **§3.2:** innehållet får inte "reproduced, copied, republished, distributed … or used in any other way without the prior written permission".
  - **§3.3:** ger endast en icke-överlåtbar rätt att använda innehållet "to the extent necessary to the use of the IBU Platform".
- Formellt täcker villkoren alltså inte användning av API:t i en egen app.
- Inga separata API-villkor eller någon robots.txt hittades för biathlonresults.com.
- Bedömning: för en **privat widget på en enda telefon**, som läser några få anrop per dag och aldrig publicerar eller återdistribuerar datan, är den praktiska risken låg. Det är samma typ av användning som många hobbyprojekt har. Datan är dessutom till stor del faktauppgifter (tider, startnummer). Publicering i Play Store eller delad backend skulle däremot kräva skriftligt tillstånd från IBU.
- Att använda datacentrets inbäddade apikey ökar risken, eftersom det kringgår en avsiktlig spärr. Gör inte det.

## 7. Rekommenderad väg

1. `Events?SeasonId={id}&Level=1` på `bw.biathlonresults.com`. Säsongs-id från `Seasons` (fältet med aktuell säsong) eller räknat från datum.
2. För veckor där `EndDate >= nu` och `StartDate <= nu + N dagar`: `Competitions?EventId=…`.
3. För lopp inom cirka 48 h: `Results?RaceId=…`. Filtrera på `Nat == "SWE"`. För stafett, ta raderna med `Leg >= 1` och laget med `Leg 0`.
4. TV-kanal: ingen IBU-källa. Återanvänd längdskidornas TV-lösning, eller använd en statisk säsongsmappning (rättigheterna för skidskytte i Sverige ligger normalt på en eller två kanaler per säsong).

### Mappning till widget-record

```ts
{
  id: RaceId,                       // "BT2627SWRLCH__SMSP"
  sport: "skidskytte",
  serie: EventClassificationId === "BTSWRLCH" ? "VM" : "Världscupen",
  ort: SportEvt.ShortDescription,   // "Otepaa": kan behöva ä/ö-fix
  land: Event.Nat,                  // IOC-kod "EST"
  gren: map(DisciplineId) + " " + km + " km",
  klass: { SM: "Herrar", SW: "Damer", MX: "Mixed" }[catId],
  start: Competition.StartTime,     // redan ISO UTC
  svenskar: Results.filter(r => r.Nat === "SWE" && r.Leg !== 0)
                   .map(r => ({ namn: fixName(r.Name), startnr: r.Leg ? `${r.Bib}-${r.Leg}` : r.Bib })),
  startlistaKlar: Results.length > 0,
}
```

## 8. Uppskattad insats

| Del | Tid |
|---|---|
| Fetch-klient + typer för Events/Competitions/Results | 1–2 h |
| Mappning (gren, klass, serie, namn, stafett, mixedlopp) + enhetstester mot sparade JSON-fixtures | 2–3 h |
| Cache-/uppdateringslogik och felhantering (401/tomt svar → behåll senaste) | 1–2 h |
| **Totalt** | **cirka 0,5–1 dag** för en TS-modul med samma recordform som längdmodulen |

Öppna punkter:
- Verifiera `IsStartList` och tidszon i samband med Hochfilzen (4–6 dec 2026).
