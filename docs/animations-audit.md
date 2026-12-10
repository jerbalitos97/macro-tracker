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

| # | Animaatio | Status | Komponentti (tiedosto:rivi) | Näkymä | Toteutustapa (1 rivi) | Skip-syy | Commit | Testattu (miten) |
|---|---|---|---|---|---|---|---|---|
| 01 | Button press | SKIP | `src/styles/global.css:267` (+ `DragReorder.tsx` whileTap 0.97) | Kaikki | – | Jo toteutettu koko appiin: delegoitu `:active` → `scale(0.965)` 55 ms alas, jousi 260 ms takaisin, reduced-motion huomioitu. Kaikki klikattavat `div`it ovat `role="button"` (tarkistettu skriptillä), joten aukkoja ei löytynyt. | – | Ei muutosta. Skripti: kaikki `onClick`-divit ovat `role="button"`. |
| 02 | Tab indicator | IMPLEMENT | `src/components/NavBar.tsx:121`, `src/views/AnalysisView.tsx:302` | Alapalkki (Fitness, Wealth, Suunnittelu, Tehtävät), Analyysi → linssivalitsin | Aktiivinen pilleri/tausta yhdeksi `m.span layoutId`:ksi, joka liukuu jousella valitun alle | | 857b787 | Playwright iPhone 13: Tänään→Paino pilleri x 17→136→182→202→212 (~200 ms); reduced motion heti. |
| 03 | Number counter | IMPLEMENT | `src/views/TodayView.tsx:195,496,500`, `src/views/WeightView.tsx:72`, `src/views/WealthView.tsx:227` | Tänään (proteiini, kirjaustila), Paino (7 pv keskiarvo), Wealth (portfolio) | Olemassa oleva `useCountUp` näihin lukuihin; kesto 300 ms, hyppyraja parametriksi | | e892a48 | Playwright: aterian poisto, proteiini 60→53→30→19→8→2→1→0 g (~250 ms); reduced motion heti. |
| 04 | Expanding cards | IMPLEMENT | `src/components/wealth/AssetCard.tsx:182,210`, `src/components/workout/GateEditor.tsx:293`, `<details>`: `AnalysisView.tsx:408`, `PlanningView.tsx:698`, `WorkoutSummary.tsx:159` | Wealth (Add value / Edit), Workout → pohjaeditori (Portti ja paikka), Analyysi, Suunnittelu, treenin yhteenveto | Uusi `Expand`-wrapper (korkeus 0→auto + fade, 220 ms); `<details>` → saman näköinen `Disclosure` | | 5dc0a60 | Playwright: Analyysi-taitos avaus 6→161→204 px, sulku 159→32→0; otsikkorivi 18 px kuten ennen. AssetCard/GateEditor: tsc + build. |
| 05 | Magnetic buttons | SKIP | – | – | – | Ensisijainen laite on puhelin (ei hoveria). Hover-laitteilla efekti olisi uusi visuaalinen käytös jota designissa ei ole. | – | – |
| 06 | Mouse spotlight | SKIP | – | – | – | Sama kuin 05: ei hoveria puhelimella, ja valokeila korteille olisi uusi visuaalinen kerros (design-muutos). | – | – |
| 07 | Icon morphing | IMPLEMENT | `src/components/workout/IntervalTimerSheet.tsx:257`, `src/components/workout/WorkoutLogger.tsx:288`, `src/components/workout/GateEditor.tsx:280` | Workout → intervallikello (Tauko/Jatka), treeniloggeri (alkulämmittely liekki→check), pohjaeditori (chevron) | Uusi `IconSwap` (scale+rotate+fade ristiinhäivytys 180 ms); chevron kääntyy 90° vaihdon sijaan | | 0b5c64c, 982f9c8 | Playwright: lämmittely liekki→check ristiinhäivytys ~140 ms, napin leveys vakio. Intervallikello ja GateEditor: tsc + build (vaativat pohjia, joita paikallistilassa ei ole). |
| 08 | Expanding buttons | SKIP | (`WorkoutTools.tsx:160` FAB, `HabitsView.tsx:370`, `GroceryView.tsx:285`) | – | – | Yhdelläkään napilla ei ole piilotettua labelia tai toimintoja joita laajentaa. Extended-FAB tai speed dial olisi uusi UI-elementti. | – | – |
| 09 | Slide direction | IMPLEMENT | `src/components/CalendarGrid.tsx:61`, `src/components/tasks/MonthCalendar.tsx:78` | Fitness → Kalenteri, Tehtävät → Kalenteri (kuukauden vaihto) | Uusi `SlideSwap`: ruudukko liukuu 24 px navigoinnin suuntaan + fade, `popLayout` | Päätason näkymänvaihto (`App.tsx:71`) jätetään leikkaukseksi tarkoituksella: commit 814fea2 ja `VIEW_MOTION`-kommentti dokumentoivat, että transform wrapperissa rikkoi `position:fixed`-elementit (FAB). | 9005b3c | Playwright: Tehtävät-kalenteri seuraava 45→33 px oikealta, edellinen 13→33 vasemmalta; reduced motion pelkkä häivytys. |
| 10 | Animated sorting | IMPLEMENT | `src/views/GroceryView.tsx:303,352` | Ostoslista | Rivit `m.div layout` + `AnimatePresence`: otettu tuote poistuu, muut sulkevat aukon, koriin siirtyvä tulee sisään | | d5737b2 | Playwright, jaettu lista + mockattu Supabase-REST: Juusto otetuksi → Omena-rivi 658→631→604→592 px; reduced motion heti. |
| 11 | Drag and drop | IMPLEMENT | `src/components/ui/DragReorder.tsx:165,197` (+ 6 käyttäjää) | Koti (työkaluruudukko), Tavat, Workout (pohjat), Wealth (assetit), treeniloggeri, pohjaeditori | Raahaus on jo olemassa, mutta muut väistävät vasta pudotuksessa. Live-esikatselujärjestys vedon aikana → muut liukuvat `layout`illa pois tieltä | | 41c2415 | Playwright: Koti-ruudukko, raahaus → muut tiilet väistävät vedon aikana (296→152 px), pudotettu asettuu ~180 ms, järjestys säilyy reloadin yli. |
| 12 | Interruptible animations | IMPLEMENT | `src/components/ui/Sheet.tsx:48,70`, `src/components/ui/Snackbar.tsx:73` | Kaikki sheetit, snackbar | Poistuva sheet `pointer-events:none` heti exitin alussa (ennen tausta söi napautukset koko sulun ajan), exit 250 ms; snackbarin "Kumoa" toimii kerran (ennen tuplapalautus) | | d943b11 | Playwright: tuplaklikkaus Kumoa ennen 22→23 ateriaa, nyt 22; sheetin sulku: tausta ei enää ota osumia (elementFromPoint). |
| 13 | Animated undo | IMPLEMENT | `src/views/GroceryView.tsx:401`, `src/views/TodayView.tsx:321,511` | Ostoslista (poisto), Tänään (aterian poisto) | Ostoslistan poistoon snackbar + Kumoa (uudelleenlisäys olemassa olevalla insertillä, ei backend-muutoksia); poistettu rivi kutistuu ja palautettu kasvaa takaisin | | ae9bfc8 | Playwright: ostoslistan poisto → snackbar → Kumoa → POST samalla osastolla, rivi häivytetään takaisin; Tänään-aterian palautus animoituu. |

**Yhteiset säännöt, tarkistettu:** kestot 160–300 ms (Motion), ease-out tai ylilyönnitön jousi; kaikki Motionin tai CSS-transitioiden varassa ja keskeytettäviä; `prefers-reduced-motion` → ei liikettä tai pelkkä fade (testattu `reducedMotion: 'reduce'` -kontekstilla); ei uusia UI-elementtejä, värejä tai layoutia. Lisäksi `chore`-commit 38f63b3 nostaa service workerin välimuistin (v94).

**Riippuvuudet commitien välillä:** kaikki `anim(NN)` nojaavat `anim(00)`:aan (MotionConfig + `lib/motion.ts`). `anim(13)` nojaa `anim(10)`:n ostoslistan AnimatePresence-riveihin.

**Regressiot:** `vitest` 34/34, savutestit (Playwright) 5/5, `tsc` puhdas.

Draft generated with AI. Reviewed and finalized by Jere.
