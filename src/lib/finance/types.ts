// Talouden kaksi dokumenttia. Suunnitelma (Plan) on mitä on tarkoitus,
// kirjanpito (Ledger) mitä tapahtui. Mikään teko ei kirjoita molempiin: kun
// kuukausi avataan, suunnitelmasta otetaan kopio, eikä suunnitelman muutos
// enää muuta avattua tai mennyttä kuukautta.

export type LineGroup = 'need' | 'living' | 'save' | 'own'
export type Card = string

export interface PlanLine {
  id: string
  name: string
  amount: number
  group: LineGroup
  /** Kassa johon siirto menee. */
  fundId?: string
  /** 'bills' = summa lasketaan yleiskuluista, 'living' = jaetaan viikoille. */
  role?: 'bills' | 'living' | 'invest' | 'housing' | 'topUp'
  /** Näinä kuukausina (1–12) raha menee toiseen kassaan. */
  redirect?: { months: number[]; fundId: string }
}

export interface PlanBill {
  id: string
  name: string
  amount: number
  /** Kuukaudenpäivä, jos tiedossa. */
  day?: number
  via?: string
}

export interface FundEvent {
  id: string
  /** YYYY-MM */
  month: string
  name: string
  /** Negatiivinen = kassaan tulee rahaa (esim. viikkorahoista). */
  amount: number
  /** Ehdollinen hankinta kytketty pois ennusteesta. */
  off?: boolean
  note?: string
}

export interface PlanFund {
  id: string
  name: string
  /** plan = saa mennä nollaan, buffer = kertyy yllätyksiä varten. */
  kind: 'plan' | 'buffer'
  goal?: number
  note?: string
  events?: FundEvent[]
}

/** Vapaamuotoinen rivi. list: 'watch' | 'milestone' | `fund:<id>` */
export interface PlanNote { id: string; list: string; title: string; text: string }

export interface Plan {
  income: number
  cards: Card[]
  /** Maksajat jotka eivät ole kassoja, esim. toinen ihminen. */
  payers: string[]
  lines: PlanLine[]
  bills: PlanBill[]
  funds: PlanFund[]
  notes: PlanNote[]
  /** Kassa johon viikon jämä menee oletuksena. */
  weekFundId?: string
  rules: {
    minInvest?: number
    maxHousingPct?: number
    raise?: { investPct: number; topUp: number; topUpMax: number }
  }
  applied: string[]
}

export interface Week {
  id: string
  start: string
  end: string
  budget: number
  label?: string
  closed?: { left: number; fundId?: string }
}

export interface MonthBill { id: string; name: string; amount: number; date?: string; via?: string; paid?: string }
export interface Transfer { id: string; name: string; amount: number; fundId?: string; note?: string; done?: string }
export interface WindfallPart { id: string; name: string; amount: number; fundId?: string }
export interface Windfall { id: string; date: string; name: string; amount: number; parts: WindfallPart[]; void?: boolean }

export interface Month {
  id: string
  start: string
  end: string
  income: number
  weeks: Week[]
  bills: MonthBill[]
  transfers: Transfer[]
  windfalls: Windfall[]
}

export interface Cover { id: string; name: string; amount: number; fundId?: string; weekId?: string }
export interface Charge {
  id: string
  date: string
  name: string
  amount: number
  card: Card
  covers: Cover[]
  settled?: string
  void?: boolean
}

/** Kassan liike. 'set' = saldo tarkistettu, sitä vanhemmat eivät enää vaikuta.
 *  `ref` sitoo liikkeen siihen mistä se syntyi. Poistettu liike jää `void`iksi
 *  paikalleen, jotta kumoaminen palauttaa sen samaan kohtaan järjestystä. */
export interface Move {
  id: string
  date: string
  fundId: string
  kind: 'move' | 'set'
  amount: number
  note?: string
  ref?: string
  void?: boolean
}

export interface Ledger {
  months: Month[]
  charges: Charge[]
  moves: Move[]
  applied: string[]
}

export const EMPTY_LEDGER: Ledger = { months: [], charges: [], moves: [], applied: [] }
export const emptyPlan = (income: number): Plan => ({
  income,
  cards: ['Debit', 'Luottokortti'],
  payers: [],
  lines: [
    { id: 'bills', name: 'Yleiskulut', amount: 0, group: 'need', role: 'bills' },
    { id: 'living', name: 'Arki, viikkorahat', amount: 0, group: 'living', role: 'living' },
  ],
  bills: [],
  funds: [],
  notes: [],
  rules: {},
  applied: [],
})
