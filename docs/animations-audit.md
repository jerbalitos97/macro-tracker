# Mikroanimaatiot: audit

**Stack:** React 18 + TypeScript + Vite + Tailwind v4, mobiili-PWA.
**Animaatiokirjasto:** `motion` 12 (Motion, ent. Framer Motion) on jo käytössä
(`LazyMotion features={domMax}` juuressa, `m.*`-komponentit: Sheet, Snackbar,
DragReorder, WorkoutSuccess). Uutta kirjastoa ei lisätä. CSS-transitiot ja
WAAPI (`pressFeedback.ts`) jäävät sinne missä ne jo ovat.

**Yhteinen pohja (commit `anim(00)`):** `MotionConfig reducedMotion="user"` juureen
ja `src/lib/motion.ts` (kestot 150–300 ms, ease-out, jousi). Kaikki Motion-animaatiot
ovat luonnostaan keskeytettäviä: uusi tavoite lähtee nykyisestä arvosta.

Status: IMPLEMENT = tässä PR:ssä tehdään jotain. SKIP = ei tehdä; syy kerrotaan,
myös silloin kun syy on "on jo olemassa".

| # | Animaatio | Status | Komponentti (tiedosto:rivi) | Näkymä | Toteutustapa (1 rivi) | Skip-syy |
|---|---|---|---|---|---|---|
| 01 | Button press | SKIP | `src/styles/global.css:267` (+ `DragReorder.tsx` whileTap 0.97) | Kaikki | – | Jo toteutettu koko appiin: delegoitu `:active` → `scale(0.965)` 55 ms alas, jousi 260 ms takaisin, reduced-motion huomioitu. Kaikki klikattavat `div`it ovat `role="button"` (tarkistettu skriptillä), joten aukkoja ei löytynyt. |
| 02 | Tab indicator | IMPLEMENT | `src/components/NavBar.tsx:121`, `src/views/AnalysisView.tsx:302` | Alapalkki (Fitness, Wealth, Suunnittelu, Tehtävät), Analyysi → linssivalitsin | Aktiivinen pilleri/tausta yhdeksi `m.span layoutId`:ksi, joka liukuu jousella valitun alle | |
| 03 | Number counter | IMPLEMENT | `src/views/TodayView.tsx:195,496,500`, `src/views/WeightView.tsx:72`, `src/views/WealthView.tsx:227` | Tänään (proteiini, kirjaustila), Paino (7 pv keskiarvo), Wealth (portfolio) | Olemassa oleva `useCountUp` näihin lukuihin; kesto 300 ms, hyppyraja parametriksi | |
| 04 | Expanding cards | IMPLEMENT | `src/components/wealth/AssetCard.tsx:182,210`, `src/components/workout/GateEditor.tsx:293`, `<details>`: `AnalysisView.tsx:408`, `PlanningView.tsx:698`, `WorkoutSummary.tsx:159` | Wealth (Add value / Edit), Workout → pohjaeditori (Portti ja paikka), Analyysi, Suunnittelu, treenin yhteenveto | Uusi `Expand`-wrapper (korkeus 0→auto + fade, 220 ms); `<details>` → saman näköinen `Disclosure` | |
| 05 | Magnetic buttons | SKIP | – | – | – | Ensisijainen laite on puhelin (ei hoveria). Hover-laitteilla efekti olisi uusi visuaalinen käytös jota designissa ei ole. |
| 06 | Mouse spotlight | SKIP | – | – | – | Sama kuin 05: ei hoveria puhelimella, ja valokeila korteille olisi uusi visuaalinen kerros (design-muutos). |
| 07 | Icon morphing | IMPLEMENT | `src/components/workout/IntervalTimerSheet.tsx:257`, `src/components/workout/WorkoutLogger.tsx:288`, `src/components/workout/GateEditor.tsx:280` | Workout → intervallikello (Tauko/Jatka), treeniloggeri (alkulämmittely liekki→check), pohjaeditori (chevron) | Uusi `IconSwap` (scale+rotate+fade ristiinhäivytys 180 ms); chevron kääntyy 90° vaihdon sijaan | |
| 08 | Expanding buttons | SKIP | (`WorkoutTools.tsx:160` FAB, `HabitsView.tsx:370`, `GroceryView.tsx:285`) | – | – | Yhdelläkään napilla ei ole piilotettua labelia tai toimintoja joita laajentaa. Extended-FAB tai speed dial olisi uusi UI-elementti. |
| 09 | Slide direction | IMPLEMENT | `src/components/CalendarGrid.tsx:61`, `src/components/tasks/MonthCalendar.tsx:78` | Fitness → Kalenteri, Tehtävät → Kalenteri (kuukauden vaihto) | Uusi `SlideSwap`: ruudukko liukuu 24 px navigoinnin suuntaan + fade, `popLayout` | Päätason näkymänvaihto (`App.tsx:71`) jätetään leikkaukseksi tarkoituksella: commit 814fea2 ja `VIEW_MOTION`-kommentti dokumentoivat, että transform wrapperissa rikkoi `position:fixed`-elementit (FAB). |
| 10 | Animated sorting | IMPLEMENT | `src/views/GroceryView.tsx:303,352` | Ostoslista | Rivit `m.div layout` + `AnimatePresence`: otettu tuote poistuu, muut sulkevat aukon, koriin siirtyvä tulee sisään | |
| 11 | Drag and drop | IMPLEMENT | `src/components/ui/DragReorder.tsx:165,197` (+ 6 käyttäjää) | Koti (työkaluruudukko), Tavat, Workout (pohjat), Wealth (assetit), treeniloggeri, pohjaeditori | Raahaus on jo olemassa, mutta muut väistävät vasta pudotuksessa. Live-esikatselujärjestys vedon aikana → muut liukuvat `layout`illa pois tieltä | |
| 12 | Interruptible animations | IMPLEMENT | `src/components/ui/Sheet.tsx:48,70`, `src/components/ui/Snackbar.tsx:73` | Kaikki sheetit, snackbar | Poistuva sheet/snackbar `pointer-events:none` heti exitin alussa (nyt taustakerros syö napautukset 420 ms, ja "Kumoa" voi laueta kahdesti); sheetin exit 250 ms | |
| 13 | Animated undo | IMPLEMENT | `src/views/GroceryView.tsx:401`, `src/views/TodayView.tsx:321,511` | Ostoslista (poisto), Tänään (aterian poisto) | Ostoslistan poistoon snackbar + Kumoa (uudelleenlisäys olemassa olevalla insertillä, ei backend-muutoksia); poistettu rivi kutistuu ja palautettu kasvaa takaisin | |

Draft generated with AI. Reviewed and finalized by Jere.
