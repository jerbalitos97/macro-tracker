// Sovelluslukko poistettu (palaute: Face ID joka avauksella). Jere halusi, ettei
// sovelluksessa ole omaa lukkoa lainkaan: Face ID kuuluu vain siihen hetkeen,
// kun kirjautuminen on vanhentunut, ja sen hoitaa iOS:n avainnipun automaattinen
// täyttö kirjautumisnäkymässä (LoginView: autocomplete username/current-password).
//
// Vanha asetus (WebAuthn-tunnisteen id + PIN-tiiviste) siivotaan laitteelta
// käynnistyksessä. Avain pysyy exportData.ts:n SENSITIVE_KEYS-listalla siltä
// varalta, että siivous ei ehtinyt ajaa ennen vientiä.

export const LOCK_KEY = 'friday.lock:v1'

export function clearLock(): void {
  try {
    localStorage.removeItem(LOCK_KEY)
  } catch {
    /* ei mitään poistettavaa */
  }
}
