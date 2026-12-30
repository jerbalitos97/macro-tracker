import { test, expect, type Page } from '@playwright/test'

// Jokainen launcherin kortti ja sen välilehdet. Lista on käsin kirjoitettu
// tarkoituksella: uusi näkymä joka ei ole tässä ei ole testattu, ja se on
// helpompi huomata puuttuvana rivinä kuin automaattisesti löydettynä.
//
// 'Talk to Friday' puuttuu, koska sillä ei ole näkymää. 'Käyttäjät' puuttuu,
// koska paikallisessa tilassa admin-työkalua ei myönnetä.
const TOOLS: { card: string; tabs: string[] }[] = [
  { card: 'Fitness',          tabs: ['Tänään', 'Kalenteri', 'Paino', 'Analyysi'] },
  { card: 'Tavat',            tabs: ['Tavat'] },
  { card: 'Talous',           tabs: ['Kuukausi', 'Kassat', 'Suunnitelma', 'Varallisuus'] },
  { card: 'Treeni',           tabs: ['Workout'] },
  { card: 'Ostokset',         tabs: ['Ostoslista'] },
  { card: 'Suunnittelu ja asetukset', tabs: ['Suunnittelu', 'Asetukset'] },
  { card: 'Tehtävät',         tabs: ['Tehtävät', 'Kalenteri'] },
  { card: 'Liikkuvuus',       tabs: ['Liikkuvuus'] },
  { card: 'Testi',            tabs: ['Testi'] },
]

/** Launcherin tunniste: työkaluruudukko. Otsikko on tervehdys, joka vaihtuu
 *  kellonajan mukaan, joten siihen ei voi tarttua. */
const launcher = (page: Page) => page.getByRole('region', { name: 'Työkalut' })

// Testi ei saa riippua verkosta eikä koskea mihinkään ulkoiseen. Google Fonts
// jumittaisi muuten `load`-tapahtuman eristetyssä ympäristössä, ja fontin
// puuttuminen ei ole se mitä tässä testataan.
test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost[:/])/, (r) => r.abort())
})

const iso = (d: Date) => d.toISOString().slice(0, 10)
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86_400_000))

// Kolme viikkoa dataa riittää siihen, että trendi, TDEE-arvio ja analyysi
// laskevat jotain eivätkä vain näytä "tarvitaan lisää dataa" -tilaa. Moni
// kaatuminen syntyy vasta kun laskettavaa on.
function fixture() {
  const meals = []
  const weights = []
  for (let i = 21; i >= 1; i--) {
    meals.push({ id: 1000 + i, date: daysAgo(i), kcal: 2100 + (i % 3) * 150, protein: 160 })
    weights.push({ id: 2000 + i, date: daysAgo(i), kg: 75 - (21 - i) * 0.04, excludeFromTrend: false })
  }
  return {
    settings: {
      startDate: daysAgo(21),
      endDate: daysAgo(-21),
      startWeight: 75,
      targetWeight: 73,
      tdee: { rest: 2350, single: 2750, double: 3050, volleyball: 2750 },
      weeklyPattern: { 0: 'rest', 1: 'rest', 2: 'single', 3: 'rest', 4: 'double', 5: 'volleyball', 6: 'single' },
      proteinTarget: 170,
    },
    events: [],
    extras: [],
    meals,
    weights,
    burns: [],
    adjustments: [],
  }
}

/** Kuittaa "lisäbudjettia jaettavaksi" -kehotteen fixturen viimeisille
 *  päiville. Kehote aukeaa jos eilinen vaje ylitti suunnitellun yli 200 kcal,
 *  ja fixturen ateriat ja päivätyypit tekevät niin vain tiettyinä viikonpäivinä
 *  — testi meni punaiseksi torstaina ja vihreäksi muina päivinä. Kehote ei ole
 *  se mitä nämä testit tarkistavat, joten se kuitataan pois alta. */
const SURPLUS_ACK = { key: 'cutdata:surplus-ack:v1', dates: [daysAgo(0), daysAgo(1), daysAgo(2)] }

/** Kerää kaatumiset. Konsolin `error` jätetään pois, koska paikallisessa tilassa
 *  osa pilvikutsuista raportoi sinne odotetusti — kaatumisen tunnistaa
 *  `pageerror`ista ja siitä, että React tyhjentää #rootin. */
function watchCrashes(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  return errors
}

async function expectAlive(page: Page, where: string, errors: string[]) {
  // Ilman error boundarya renderöintivirhe irrottaa koko puun: #root jää
  // tyhjäksi ja puhelimessa näkyy musta ruutu.
  await expect(page.locator('#root > *').first(), `${where}: #root on tyhjä`).toBeVisible()
  expect(errors, `${where}: kaatui`).toEqual([])
}

test('käynnistyy tyhjällä datalla', async ({ page }) => {
  const errors = watchCrashes(page)
  await page.goto('/')
  await expect(launcher(page)).toBeVisible()
  await expectAlive(page, 'launcher', errors)
})

for (const seeded of [false, true]) {
  test(`jokainen näkymä piirtyy (${seeded ? 'datalla' : 'tyhjänä'})`, async ({ page }) => {
    if (seeded) {
      await page.addInitScript((data) => {
        if (!localStorage.getItem('cutdata:v1')) localStorage.setItem('cutdata:v1', JSON.stringify(data.d))
        if (!localStorage.getItem(data.ack.key)) localStorage.setItem(data.ack.key, JSON.stringify(data.ack.dates))
      }, { d: fixture(), ack: SURPLUS_ACK })
    }
    const errors = watchCrashes(page)
    await page.goto('/')
    await expect(launcher(page)).toBeVisible()

    for (const tool of TOOLS) {
      await page.getByRole('button', { name: tool.card, exact: true }).click()
      // Yhden näkymän työkalulla ei ole alapalkkia: näkymän tunnistaa
      // yläpalkin otsikosta.
      if (tool.tabs.length === 1) {
        await expect(page.getByRole('banner').getByRole('heading', { name: tool.tabs[0], exact: true })).toBeVisible()
        await expectAlive(page, tool.card, errors)
      }
      for (const tab of tool.tabs.length > 1 ? tool.tabs : []) {
        await page.getByRole('tab', { name: tab, exact: true }).click()
        await expect(page.getByRole('tab', { name: tab, exact: true })).toHaveAttribute('aria-selected', 'true')
        await expectAlive(page, `${tool.card} › ${tab}`, errors)
      }
      await page.getByRole('button', { name: 'Vaihda työkalua' }).click()
      await expect(launcher(page)).toBeVisible()
    }
  })
}

test('paikallinen data säilyy uudelleenlatauksen yli', async ({ page }) => {
  // localStorage on monen työkalun ainoa totuus. Build joka "siivoaa" tai
  // migroi sen väärin on se virhe, jota rollback ei korjaa.
  const data = fixture()
  await page.addInitScript(({ d, ack }) => {
    if (!localStorage.getItem('cutdata:v1')) localStorage.setItem('cutdata:v1', JSON.stringify(d))
    if (!localStorage.getItem(ack.key)) localStorage.setItem(ack.key, JSON.stringify(ack.dates))
  }, { d: data, ack: SURPLUS_ACK })
  const errors = watchCrashes(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Fitness', exact: true }).click()
  await page.getByRole('tab', { name: 'Paino', exact: true }).click()
  await page.reload()
  await expect(launcher(page)).toBeVisible()

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('cutdata:v1') ?? 'null'))
  expect(stored?.meals?.length, 'ateriat hävisivät').toBe(data.meals.length)
  expect(stored?.weights?.length, 'punnitukset hävisivät').toBe(data.weights.length)
  expect(stored?.settings?.tdee).toEqual(data.settings.tdee)
  await expectAlive(page, 'reload', errors)
})

test('kirjaustila ilman tavoitejaksoa: ateria kirjautuu ja näkyy kalenterissa', async ({ page }) => {
  // Käyttäjä jonka jakso on päättynyt tai jota ei ole koskaan ollut (esim.
  // pelkkä kalorien kirjaaja). Ennen tätä Tänään näytti vain "ei cut-jakson
  // sisällä" eikä mitään voinut kirjata.
  const data = { ...fixture(), meals: [], weights: [] }
  data.settings = { ...data.settings, startDate: daysAgo(90), endDate: daysAgo(60) }
  await page.addInitScript((d) => {
    if (!localStorage.getItem('cutdata:v1')) localStorage.setItem('cutdata:v1', JSON.stringify(d))
  }, data)
  const errors = watchCrashes(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Fitness', exact: true }).click()

  await expect(page.getByText('Syöty tänään')).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Analyysi', exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'Kirjaa ateria' }).click()
  await page.getByLabel('Kalorit').fill('640')
  await page.getByRole('button', { name: 'Tallenna', exact: true }).click()
  await expect(page.getByText('Ateriat (1)')).toBeVisible()

  await page.getByRole('tab', { name: 'Kalenteri', exact: true }).click()
  await expect(page.getByText('640 kcal')).toBeVisible()
  await expectAlive(page, 'kirjaustila', errors)
})

test('talous: suunnitelma, kuukausi, ostos ja viikon sulkeminen säilyvät', async ({ page }) => {
  // Koko ketju tyhjästä: jos jokin lenkki katkeaa, rahakirjaus katoaa hiljaa.
  const errors = watchCrashes(page)
  const tab = (name: string) => page.getByRole('tab', { name, exact: true }).click()
  await page.goto('/')
  await page.getByRole('button', { name: 'Talous', exact: true }).click()
  await page.getByLabel('Nettopalkka kuukaudessa, €').fill('1000')
  await page.getByRole('button', { name: 'Aloita' }).click()

  await tab('Suunnitelma')
  await page.getByRole('button', { name: /Arki, viikkorahat/ }).click()
  await page.getByLabel('€ kuukaudessa').fill('450')
  await page.getByRole('button', { name: 'Tallenna', exact: true }).click()
  await expect(page.getByText('550 € jakamatta')).toBeVisible()

  await tab('Kassat')
  await page.getByRole('button', { name: 'Lisää kassa' }).click()
  await page.getByLabel('Nimi').fill('Matka')
  await page.getByLabel('Kuukaudessa, €').fill('100')
  await page.getByRole('button', { name: 'Tallenna', exact: true }).click()
  await page.getByRole('button', { name: /Matka/ }).click()
  await page.getByLabel('Saldo tilillä nyt, €').fill('300')
  await page.getByRole('button', { name: 'Tallenna saldo' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await tab('Kuukausi')
  await page.getByRole('button', { name: 'Avaa kuukausi' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Avaa kuukausi' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: 'Kirjaa', exact: true }).click()
  await page.getByLabel('Summa, €').fill('12,50')
  await page.getByLabel('Mitä').fill('Lounas')
  await page.getByRole('button', { name: 'Tallenna', exact: true }).click()
  await expect(page.getByText('12,50 € ilman maksajaa')).toBeVisible()
  // Sulkeutuva paneeli on hetken DOMissa, ja siinä on samannimiset napit.
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: /Lounas/ }).click()
  await page.getByRole('button', { name: 'Matka', exact: true }).click()
  await page.getByRole('button', { name: 'Maksettu kortille' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: 'Sulje viikko 1' }).click()
  await page.getByLabel('Paljonko jäi, €').fill('20')
  await page.getByRole('dialog').getByRole('button', { name: 'Sulje viikko' }).click()

  await page.reload()
  await page.getByRole('button', { name: 'Talous', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Sulje viikko 2' })).toBeVisible()
  await tab('Kassat')
  await expect(page.getByRole('button', { name: /Matka/ })).toContainText('307,50')
  await expectAlive(page, 'talous', errors)
})

test('treeni: liikkeen huomio säilyy, näkyy yhteenvedossa ja ensi kerralla', async ({ page }) => {
  const errors = watchCrashes(page)
  const ex = { id: 'e1', name: 'Kyykky', sets: [{ reps: 5, weight: 100 }] }
  const base = { name: 'Jalat', createdAt: '2026-01-01T10:00:00Z', updatedAt: '2026-01-01T10:00:00Z' }
  await page.addInitScript(({ past, draft }) => {
    if (localStorage.getItem('mimir.workouts.history:v1')) return
    localStorage.setItem('mimir.workouts.history:v1', JSON.stringify([past]))
    localStorage.setItem('mimir.workouts.draft:v1', JSON.stringify([draft]))
  }, {
    past: { ...base, id: 'w1', date: daysAgo(3), completed: true, exercises: [{ ...ex, remark: 'Selkä pyöristyi' }] },
    draft: { ...base, id: 'w2', date: daysAgo(0), completed: false, exercises: [ex] },
  })
  const open = async () => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Treeni', exact: true }).click()
    await page.getByRole('button', { name: /Jatka/ }).first().click()
    await page.getByRole('button', { name: /^Kyykky,/ }).click()
  }
  await open()
  await expect(page.getByText('Selkä pyöristyi')).toBeVisible()
  await page.getByLabel('Huomio').fill('Kevyt, lisää 5 kg')
  // Sarjan muokkaus huomion jälkeen ei saa pyyhkiä sitä.
  await page.getByRole('button', { name: 'Merkitse sarja tehdyksi' }).click()
  await open()
  await expect(page.getByLabel('Huomio')).toHaveValue('Kevyt, lisää 5 kg')
  await page.getByRole('button', { name: 'Valmis', exact: true }).click()
  await page.getByRole('button', { name: 'Päätä treeni' }).click()
  await expect(page.getByText('Kevyt, lisää 5 kg')).toBeVisible({ timeout: 10_000 })
  await expectAlive(page, 'huomio', errors)
})

test('treeni: pitkä liikelista vierii sormella eikä sivu zoomaa', async ({ page }) => {
  const stamp = { createdAt: '2026-01-01T10:00:00Z', updatedAt: '2026-01-01T10:00:00Z' }
  await page.addInitScript(({ past, draft }) => {
    localStorage.setItem('mimir.workouts.history:v1', JSON.stringify([past]))
    localStorage.setItem('mimir.workouts.draft:v1', JSON.stringify([draft]))
  }, {
    past: {
      ...stamp, id: 'w1', name: 'Treeni', date: daysAgo(3), completed: true,
      exercises: Array.from({ length: 30 }, (_, i) => ({ id: `e${i}`, name: `Liike ${i} + pitkä yhdistelmä leuanvetoa ja dippejä`, sets: [{ reps: 1 }] })),
    },
    draft: { ...stamp, id: 'w2', name: 'Treeni', date: daysAgo(0), completed: false, exercises: [] },
  })
  await page.goto('/')
  // Chromium ei zoomaa fokuksesta, joten tässä voi tarkistaa vain eston.
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /user-scalable=no/)
  await page.getByRole('button', { name: 'Treeni', exact: true }).click()
  await page.getByRole('button', { name: /Jatka/ }).first().click()
  await page.getByRole('button', { name: 'Lisää liike' }).click()
  await expect(page.getByPlaceholder('Hae tai kirjoita uusi')).not.toBeFocused()

  const first = page.getByRole('button', { name: /^Liike 0 / })
  // Odotetaan että paneeli on noussut paikalleen.
  await expect.poll(async () => {
    const a = (await first.boundingBox())?.y
    await page.waitForTimeout(100)
    return a !== undefined && a === (await first.boundingBox())?.y
  }).toBe(true)
  const box = (await first.boundingBox())!
  const cdp = await page.context().newCDPSession(page)
  const y0 = box.y + 200
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 150, y: y0 }] })
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 150, y: y0 - i * 18 }] })
    await page.waitForTimeout(16)
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect.poll(async () => (await first.boundingBox())!.y).toBeLessThan(box.y - 80)
})
