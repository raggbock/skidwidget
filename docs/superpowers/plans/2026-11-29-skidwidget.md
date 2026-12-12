# Skidwidget Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** En Android-hemskärmswidget som visar kommande längdlopp (världscup + VM) med starttid i svensk tid, svenska deltagare och tv-kanal, matad av en egen backend som även en framtida iPhone-widget kan läsa.

**Architecture:** TypeScript-backend på Vercel skrapar fis-ski.com, normaliserar till en JSON-lista och sparar den i Vercel Blob; `GET /api/races` serverar den. GitHub Actions cron triggar `POST /api/refresh` varje timme. Android-app i Kotlin med Jetpack Glance-widgets läser JSON:en, cachar lokalt och uppdateras via WorkManager.

**Tech Stack:** Node 22, TypeScript, Vitest, cheerio, @vercel/blob, Vercel Functions; Kotlin, Jetpack Glance, Jetpack Compose, WorkManager, OkHttp, kotlinx.serialization, JUnit.

**Spec:** `docs/superpowers/specs/2026-11-29-skidwidget-design.md`

## Global Constraints

- Tider lagras i UTC (ISO 8601 med `Z`) i backend; visas i `Europe/Stockholm` i klienten.
- Tidsfönster: idag (Stockholm) + 7 dagar framåt.
- Tävlingar v1: FIS längd, kategori `WC` och `WSC` (VM) samt `OWG` (OS), damer och herrar. Skidskytte ingår inte i v1.
- Svenskar = nation `SWE` i startlistan. Ingen startlista → `startlistaKlar: false`, widgeten visar "Startlista ej klar".
- TV: ingen gissning. Ingen regel → `tv: null`, widgeten visar "Okänd kanal". Serieregel → `tvSakerhet: "trolig"` och "trol." visas; loppundantag → `"bekraftad"`.
- Gammal data märks alltid med "Uppdaterad HH:MM"; äldre än 6 h visas i varningsfärg.
- Skrapning: max en request åt gången mot fis-ski.com, User-Agent `skidwidget/1.0 (personal use)`, inga parallella anrop.
- Hemligheter (`REFRESH_TOKEN`, `BLOB_READ_WRITE_TOKEN`) endast i env/GitHub Secrets, aldrig i repot.
- Android: minSdk 26, targetSdk 35, paket `se.skidwidget`.
- Allt UI på svenska.

## Review Focus

1. **Tidszon och sommartid:** lopp i Ruka (EET) eller Canmore anges i lokal tid på FIS; ett lopp 10:00 i Ruka ska visas 09:00 i Stockholm, och lopp kring sommartidsbytet (sista söndagen i mars) får inte bli en timme fel. → test i Task 3.
2. **Årsskifte i säsongen:** FIS anger "01 Jan" utan år; i säsong 2027 är nov/dec = 2026 och jan–jun = 2027. → test i Task 3.
3. **Inställt eller tid saknas:** lopp med status inställt (`C`-markering/"Cancelled") eller utan klockslag får inte krascha eller tyst försvinna; inställt filtreras bort, saknad tid ger `startTidKand: false` och visas som "Tid ej klar". → test i Task 3.
4. **FIS ändrar sajten:** om parsern ger 0 lopp från en icke-tom kalender får backend inte skriva över senaste goda data med en tom lista; den behåller förra listan och sätter `fel.fis`. → test i Task 6.
5. **Telefonen offline / backend nere:** widgeten ska visa cachad lista med "Uppdaterad"-tid, inte en tom ruta. → test i Task 9.

---

## File Structure

```
skidwidget/
  backend/
    package.json, tsconfig.json, vitest.config.ts, vercel.json
    src/model.ts           Race, Athlete, RacesPayload-typer
    src/tz.ts              nation → IANA-zon, lokal tid → UTC
    src/fis/calendar.ts    parseCalendar
    src/fis/event.ts       parseEventRaces
    src/fis/startlist.ts   parseStartList
    src/tv.ts              applyTv + tv-rules.json
    src/build.ts           buildPayload (orkestrering, fönster, fel)
    src/store.ts           läs/skriv payload i Vercel Blob
    api/races.ts           GET
    api/refresh.ts         POST (token)
    test/fixtures/*.html   sparade FIS-sidor
    test/*.test.ts
  .github/workflows/refresh.yml
  android/                 Android Studio-projekt (app-modul)
  docs/biathlon-spike.md   rapport från skidskyttespåret
```

---

### Task 1: Backend-skelett och datamodell

**Files:**
- Create: `backend/package.json`, `backend/tsconfig.json`, `backend/vitest.config.ts`, `backend/src/model.ts`, `backend/test/model.test.ts`, `.gitignore`

**Interfaces:**
- Produces:
  ```ts
  type Sport = "langd" | "skidskytte";
  interface Athlete { namn: string; startnr: number | null }
  interface TvInfo { kanal: string; stream: string | null }
  interface Race {
    id: string;              // "fis-<raceid>"
    sport: Sport; serie: string;  // "Världscupen" | "VM" | "OS" | "Tour de Ski"
    ort: string; land: string;     // land = FIS-nationskod, t.ex. "FIN"
    gren: string; klass: "Damer" | "Herrar" | "Mixed";
    start: string;           // ISO UTC
    startTidKand: boolean;
    svenskar: Athlete[]; startlistaKlar: boolean;
    tv: TvInfo[] | null; tvSakerhet: "bekraftad" | "trolig" | null;
    kalla: string;           // URL till FIS-loppet
  }
  interface RacesPayload { uppdaterad: string; races: Race[]; fel: Partial<Record<"fis" | "ibu", string>> }
  function sortRaces(races: Race[]): Race[]  // stigande på start, sedan id
  ```

- [ ] **Step 1:** `git init` i `C:\Projects\skidwidget`, `npm init` i `backend/`, installera `typescript vitest cheerio @vercel/blob @vercel/node luxon @types/luxon`.
- [ ] **Step 2: Failing test** `sortRaces orders by start then id`: tre lopp med starter `2026-12-05T10:00Z`, `2026-12-04T12:00Z`, `2026-12-05T10:00Z` (id `b`, `a`, `c`) → ordning `a`, `b`, `c`.
- [ ] **Step 3:** Run `npx vitest run` → FAIL.
- [ ] **Step 4:** Implementera typerna och `sortRaces` i `src/model.ts`.
- [ ] **Step 5:** Run `npx vitest run` → PASS.
- [ ] **Step 6:** Commit `feat(backend): skeleton and race model`.

### Task 2: FIS-kalenderparser

**Files:**
- Create: `backend/src/fis/calendar.ts`, `backend/test/fixtures/fis-calendar-wc-2027.html`, `backend/test/calendar.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface FisEvent { eventId: string; ort: string; land: string; kategori: "WC" | "WSC" | "OWG" | "SWC"; datumFran: string; datumTill: string } // datum ISO yyyy-mm-dd
  function parseCalendar(html: string): FisEvent[]
  function calendarUrl(season: number, category: string): string
  // https://www.fis-ski.com/DB/cross-country/calendar-results.html?sectorcode=CC&seasoncode=<season>&categorycode=<category>
  ```
  `SWC` = etapp i Tour de Ski; mappas till serie "Tour de Ski" senare.

- [ ] **Step 1:** Spara fixture: `curl -A "Mozilla/5.0" "<calendarUrl(2027,'WC')>" -o test/fixtures/fis-calendar-wc-2027.html`.
- [ ] **Step 2: Failing tests:**
  - `parses Ruka`: innehåller `{eventId: "63002", ort: "Ruka", land: "FIN", kategori: "WC", datumFran: "2026-11-27", datumTill: "2026-11-29"}`.
  - `handles year rollover`: Les Rousses har `datumFran: "2027-01-01"`.
  - `parses all events`: `length >= 12`, inga dubbletter av `eventId` (sidan har mobil- och desktoprader).
- [ ] **Step 3:** Run → FAIL.
- [ ] **Step 4:** Implementera med cheerio: rader är `a[href*="eventid="]`; datumtexten t.ex. "27-29 Nov 2026" / "16 Mar 2027" / "30 Dec 2026-01 Jan 2027" ska klaras.
- [ ] **Step 5:** Run → PASS. **Step 6:** Commit `feat(fis): calendar parser`.

### Task 3: FIS-eventparser med tidszon

**Files:**
- Create: `backend/src/tz.ts`, `backend/src/fis/event.ts`, `backend/test/fixtures/fis-event-63002.html`, `backend/test/event.test.ts`, `backend/test/tz.test.ts`

**Interfaces:**
- Consumes: `FisEvent` (Task 2).
- Produces:
  ```ts
  const NATION_TZ: Record<string, string> // FIN→Europe/Helsinki, NOR/SWE/GER/ITA/SUI/FRA/AUT/SLO/CZE/POL/EST(→Europe/Tallinn)…, CAN→America/Edmonton, USA→America/Denver, CHN→Asia/Shanghai, JPN→Asia/Tokyo
  function localToUtc(date: string /*yyyy-mm-dd*/, time: string /*HH:MM*/, nation: string): string // ISO UTC; kastar på okänd nation
  interface FisRace { raceId: string; datum: string; tid: string | null; gren: string; kategori: string; kon: "W" | "M" | "X"; installt: boolean }
  function parseEventRaces(html: string, seasonYear: number): FisRace[]
  function eventUrl(eventId: string, season: number): string
  // https://www.fis-ski.com/DB/general/event-details.html?sectorcode=CC&eventid=<id>&seasoncode=<season>
  ```
  Årsregel: månad jul–dec → `seasonYear - 1`, jan–jun → `seasonYear`.

- [ ] **Step 1:** Spara fixture för event 63002 (Ruka).
- [ ] **Step 2: Failing tests (tz):**
  - `localToUtc("2026-11-29","11:00","FIN") === "2026-11-29T09:00:00.000Z"`
  - `localToUtc("2027-03-28","10:00","NOR") === "2027-03-28T08:00:00.000Z"` (sommartid har börjat)
  - `localToUtc("2027-03-27","10:00","NOR") === "2027-03-27T09:00:00.000Z"`
  - okänd nation `"XYZ"` kastar.
- [ ] **Step 3: Failing tests (event):**
  - Ruka-fixturen ger ett lopp `{datum: "2026-11-29", tid: "11:00", gren: "20km Mass Start Free", kategori: "WC", kon: "M"}`.
  - Sprintkvalen finns med kategori `"SPWQ"`, t.ex. `{datum: "2026-11-28", tid: "09:45", kon: "W"}`.
  - `seasonYear` 2027 och rad "01 Jan" → `datum: "2027-01-01"` (konstruerat HTML-snutt-test).
  - Rad med status inställt → `installt: true`; rad utan klockslag → `tid: null`.
- [ ] **Step 4:** Run → FAIL. **Step 5:** Implementera med luxon. **Step 6:** Run → PASS. **Step 7:** Commit `feat(fis): event parser with timezone`.

### Task 4: FIS-startlisteparser

**Files:**
- Create: `backend/src/fis/startlist.ts`, `backend/test/fixtures/fis-race-<id>.html` (avslutat lopp, Ruka 10 km damer), `backend/test/fixtures/fis-race-nostart.html` (kommande lopp utan startlista), `backend/test/startlist.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface StartList { publicerad: boolean; svenskar: Athlete[] }
  function parseStartList(html: string): StartList
  function raceUrl(raceId: string): string // https://www.fis-ski.com/DB/general/results.html?sectorcode=CC&raceid=<id>
  ```
  Rader: `a.table-row` med `.athlete-name` ("ANDERSSON Ebba" → "Ebba Andersson"), nation `.country__name-short`, startnummer från bib-kolumnen. Stafett: lagrad med SWE → varje svensk lagmedlem som Athlete, `namn` prefixas inte.

- [ ] **Step 1:** Spara fixtures (hitta ett kommande lopp, t.ex. Trondheim, för `nostart`).
- [ ] **Step 2: Failing tests:** `finds Ebba Andersson` (namn `"Ebba Andersson"`, `publicerad: true`, alla svenskar har `startnr` ≠ null); `no SWE rows from other nations` (antal svenskar = antal `flag-SWE` i fixturen); `unpublished` → `{publicerad: false, svenskar: []}`.
- [ ] **Step 3:** Run → FAIL. **Step 4:** Implementera. **Step 5:** Run → PASS. **Step 6:** Commit `feat(fis): start list parser`.

### Task 5: TV-regler

**Files:**
- Create: `backend/src/tv.ts`, `backend/src/tv-rules.json`, `backend/test/tv.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface TvRules {
    serier: { sport: Sport; serie: string; tv: TvInfo[]; kalla: string }[];
    lopp: { raceId: string; tv: TvInfo[]; kalla: string }[];  // bekräftade undantag
  }
  function applyTv(race: Race, rules: TvRules): Race
  ```
  Ordning: loppundantag → `bekraftad`; annars serieregel → `trolig`; annars `tv: null, tvSakerhet: null`.

- [ ] **Step 1: Failing tests:** de tre fallen ovan med en inline-regeluppsättning.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implementera; `tv-rules.json` börjar tom (`{"serier":[],"lopp":[]}`) — fylls i Task 12. **Step 4:** Run → PASS. **Step 5:** Commit `feat: tv rules`.

### Task 6: Aggregering (buildPayload)

**Files:**
- Create: `backend/src/build.ts`, `backend/test/build.test.ts`

**Interfaces:**
- Consumes: Task 1–5.
- Produces:
  ```ts
  type Fetcher = (url: string) => Promise<string>;
  function buildPayload(now: Date, fetch: Fetcher, rules: TvRules, previous: RacesPayload | null): Promise<RacesPayload>
  ```
  Regler: säsong = år för juli–juni-säsongens slut; hämta kalender för `WC` (innehåller även Tour de Ski-etapperna som `SWC`), `WSC`, `OWG`; deduplicera event på `eventId` och lopp på `raceId`; bara event som överlappar fönstret; sprintkval (`SPWQ`/`TSPQ`) behålls som egna rader med `gren` från FIS (t.ex. "1.2km Sprint Qualification Classic") och serie från eventets kategori; hoppa över `installt`; serie: WC→"Världscupen", SWC→"Tour de Ski", WSC→"VM", OWG→"OS"; klass W→Damer, M→Herrar, X→Mixed. Startlistor hämtas bara för lopp inom 48 h. Anrop sekventiellt.
  Felhantering: om någon fetch kastar eller kalendern ger 0 event trots att sidan > 10 kB → returnera `previous.races` (filtrerade till fönstret) med `fel.fis` satt; `uppdaterad` sätts bara vid lyckad körning.

- [ ] **Step 1: Failing tests** (fake-fetcher som serverar fixtures per URL):
  - `now = 2026-11-29T06:00Z` ger Ruka herrar 20 km med `start: "2026-11-29T09:00:00.000Z"`, `serie: "Världscupen"`, och inget `raceId` förekommer två gånger.
  - `now = 2026-11-28T06:00Z` ger damernas sprintkval i Ruka med `start: "2026-11-28T07:45:00.000Z"`.
  - Lopp före idag (Stockholm) eller efter +7 dagar finns inte med.
  - `fetch` som kastar → payload har samma `races` som `previous` och `fel.fis` satt, `uppdaterad` oförändrad.
  - Kalender som parsas till 0 event → samma beteende som ovan.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implementera. **Step 4:** Run → PASS. **Step 5:** Commit `feat: build payload`.

### Task 7: API och lagring, deploy till Vercel

**Files:**
- Create: `backend/src/store.ts`, `backend/api/races.ts`, `backend/api/refresh.ts`, `backend/vercel.json`, `backend/test/api.test.ts`

**Interfaces:**
- Produces:
  ```ts
  function readPayload(): Promise<RacesPayload | null>   // blob "races.json"
  function writePayload(p: RacesPayload): Promise<void>
  // GET /api/races → 200 RacesPayload (eller {uppdaterad:null,races:[],fel:{}} om tomt), Cache-Control: s-maxage=300
  // POST /api/refresh, header Authorization: Bearer <REFRESH_TOKEN> → 200 {antal, fel}; fel token → 401
  ```

- [ ] **Step 1: Failing tests:** `refresh` utan/fel token → 401; med rätt token anropar `buildPayload` och `writePayload` (mockade). `races` returnerar lagrad payload.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implementera. **Step 4:** Run → PASS. **Step 5:** Commit.
- [ ] **Step 6:** Deploy: `npx vercel` (användaren loggar in med `! npx vercel login` vid behov), skapa Blob-store, sätt `REFRESH_TOKEN`. **Fråga användaren före första deploy.**
- [ ] **Step 7:** Verifiera: `curl -X POST -H "Authorization: Bearer $T" <url>/api/refresh` → 200; `curl <url>/api/races` → JSON med minst ett lopp under en tävlingsvecka.

### Task 8: GitHub Actions-schema

**Files:**
- Create: `.github/workflows/refresh.yml`

- [ ] **Step 1:** Workflow med `schedule: cron: "7 * * * *"` och `workflow_dispatch`, ett steg `curl -fsS -X POST -H "Authorization: Bearer ${{ secrets.REFRESH_TOKEN }}" ${{ secrets.REFRESH_URL }}`.
- [ ] **Step 2:** Skapa privat GitHub-repo `skidwidget` och pusha — **fråga användaren först**. Sätt secrets med `gh secret set`.
- [ ] **Step 3:** Verifiera: `gh workflow run refresh.yml` → körningen grön; `/api/races` `uppdaterad` ändras.

### Task 9: Android-projekt och datalager

**Files:**
- Create: `android/` (Android Studio "Empty Activity", Compose), `app/src/main/java/se/skidwidget/data/{Models.kt,RaceRepository.kt,Format.kt}`, `app/src/test/.../FormatTest.kt`, `RaceRepositoryTest.kt`

**Interfaces:**
- Consumes: JSON-formatet från Task 1 (fält 1:1, `@Serializable`).
- Produces:
  ```kotlin
  class RaceRepository(context: Context, http: OkHttpClient, baseUrl: String) {
    suspend fun refresh(): Result<RacesPayload>   // hämtar, sparar i filesDir/races.json
    fun cached(): RacesPayload?                    // senast sparade
  }
  fun groupByDay(races: List<Race>, zone: ZoneId = STHLM): Map<LocalDate, List<Race>>
  fun formatTime(race: Race, zone: ZoneId = STHLM): String        // "09:00" eller "Tid ej klar"
  fun formatTv(race: Race): String                                // "SVT2 · SVT Play", "SVT2 trol.", "Okänd kanal"
  fun formatSvenskar(race: Race, max: Int): String                // "E. Andersson, F. Karlsson +3", "Startlista ej klar", "Inga svenskar"
  fun isStale(payload: RacesPayload, now: Instant): Boolean       // > 6 h
  ```
  `baseUrl` i `BuildConfig.API_BASE_URL` (sätts i `build.gradle.kts`).

- [ ] **Step 1: Failing tests:** `formatTime` för `2026-11-29T09:00:00Z` → `"10:00"`; `formatTv` tre fallen; `formatSvenskar` med 5 namn och `max=2` → `"E. Andersson, F. Karlsson +3"`; `startlistaKlar=false` → `"Startlista ej klar"`; `isStale` vid 6 h 1 min → true; `RaceRepository.refresh` mot MockWebServer som svarar 500 → `Result.failure` och `cached()` returnerar fortfarande förra payloaden (Review Focus 5).
- [ ] **Step 2:** Run `./gradlew test` → FAIL. **Step 3:** Implementera. **Step 4:** Run → PASS. **Step 5:** Commit `feat(android): data layer`.

### Task 10: Glance-widgets och schemaläggning

**Files:**
- Create: `app/src/main/java/se/skidwidget/widget/{NextRaceWidget.kt,RaceListWidget.kt,Receivers.kt,RefreshWorker.kt,RefreshAction.kt}`, `res/xml/next_race_info.xml`, `res/xml/race_list_info.xml`
- Modify: `AndroidManifest.xml` (receivers, INTERNET)

**Interfaces:**
- Consumes: Task 9.
- Produces: `RefreshWorker` (CoroutineWorker) som kör `refresh()` och `updateAll` på båda widgets; schemaläggs som unik periodisk work `"race-refresh"`, 30 min, krav nätverk, vid appstart och widget `onEnabled`.

- [ ] **Step 1:** Liten widget (2×1): nästa lopp — tid, sportikon, "Ort · gren · klass", svenskar (max 1 rad), tv.
- [ ] **Step 2:** Stor widget (4×3, skalbar): `LazyColumn` grupperad per dag med rubrik "Idag"/"Imorgon"/"Lör 5 dec", rader som ovan; sidfot "Uppdaterad HH:MM" (varningsfärg om `isStale`) + uppdateringsknapp (`RefreshAction` → engångs-`RefreshWorker`).
- [ ] **Step 3:** Tom lista → "Inga lopp kommande 7 dagar". Ingen cache alls → "Hämtar…".
- [ ] **Step 4:** Färger via `GlanceTheme` (följer mörkt/ljust läge).
- [ ] **Step 5:** Verifiera på emulator/telefon: lägg till båda widgets, tryck uppdatera, slå av nätet → cachad data visas med "Uppdaterad"-tid. Ta skärmdump. Commit `feat(android): widgets`.

### Task 11: Detaljvy i appen

**Files:**
- Modify: `MainActivity.kt`; Create: `ui/RaceListScreen.kt`

- [ ] **Step 1:** Compose-lista med alla lopp grupperade per dag, alla svenskar med startnummer, tv-rad och länk "Öppna på FIS" (`kalla`). Pull-to-refresh anropar `refresh()`.
- [ ] **Step 2:** Tryck på widget öppnar `MainActivity` (`actionStartActivity`).
- [ ] **Step 3:** Verifiera på telefon; commit `feat(android): race list screen`.

### Task 12: TV-regler för säsongen 2026/27

**Files:**
- Modify: `backend/src/tv-rules.json`

- [ ] **Step 1:** Ta reda på vilka svenska kanaler/tjänster som har rättigheter till FIS världscup längd, Tour de Ski och VM 2027 säsongen 2026/27. Godkända källor: kanalernas egna pressmeddelanden, tablåer eller programsidor. Varje regel får `kalla`-URL.
- [ ] **Step 2:** Fyll i `serier`. Där rättigheterna är oklara: ingen regel (hellre "Okänd kanal").
- [ ] **Step 3:** Visa användaren listan med källor innan commit.

### Task 13 (parallellt spår): Skidskytte-utredning

**Files:**
- Create: `docs/biathlon-spike.md`

- [ ] **Step 1:** Kartlägg öppna vägar: biathlonresults.com-endpoints som svarar utan token (`Seasons` gör det; testa `Competitions`, `CISBios`, `StartList` m.fl.), officiella kalenderflöden (iCal) från IBU/biathlonworld.com.
- [ ] **Step 2:** Om inget öppet räcker: beskriv hur sajtens egen webbklient hämtar data (vilken token/header, varifrån), utan att bygga in det.
- [ ] **Step 3:** Rapportera: vad som går, hur stabilt, risk mot villkor, uppskattad insats för en `src/ibu/`-modul som ger `Race` med `sport: "skidskytte"`. Användaren beslutar innan något byggs.
