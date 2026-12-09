export type Dict = Record<string, string>;

export const de: Dict = {
  title: "Datenschutz-Einstellungen",
  intro:
    "Mit Ihrer Einwilligung speichern bzw. lesen wir Informationen auf Ihrem Gerät (Cookies u. Ä.) und verarbeiten personenbezogene Daten für folgende Zwecke:",
  recipients: "Eingebundene Dienste: {count} ({names}).",
  thirdCountry: "Einige Dienste ({names}) verarbeiten Daten auch außerhalb der EU/des EWR, z. B. in den USA.",
  withdraw:
    "Sie können Ihre Auswahl jederzeit über den Button „Datenschutz-Einstellungen“ unten links ändern oder widerrufen. Ohne Ihre Einwilligung bleiben diese Dienste deaktiviert.",
  gpc: "Ihr Browser sendet das Signal „Global Privacy Control“. Marketing bleibt daher deaktiviert, sofern Sie es nicht ausdrücklich in den Einstellungen aktivieren.",
  acceptAll: "Alle akzeptieren",
  rejectAll: "Alle ablehnen",
  settings: "Einstellungen",
  save: "Auswahl speichern",
  back: "Zurück",
  close: "Schließen",
  privacy: "Datenschutzerklärung",
  imprint: "Impressum",
  reopen: "Datenschutz-Einstellungen öffnen",
  settingsTitle: "Einstellungen anpassen",
  settingsIntro: "Wählen Sie, welchen Kategorien Sie zustimmen. Nicht ausgewählte Kategorien bleiben deaktiviert.",
  alwaysOn: "Immer aktiv",
  services: "Dienste",
  provider: "Anbieter",
  duration: "Speicherdauer",
  outsideEu: "Datenverarbeitung außerhalb der EU/des EWR",
  cat_necessary: "Notwendig",
  cat_necessary_desc: "Erforderlich für den Betrieb der Website, z. B. zum Speichern Ihrer Datenschutz-Auswahl. Diese Technologien sind nach § 25 Abs. 2 TDDDG ohne Einwilligung zulässig.",
  cat_preferences: "Präferenzen",
  cat_preferences_desc: "Speichern Einstellungen wie Sprache oder Region über Ihren Besuch hinaus.",
  cat_statistics: "Statistik",
  cat_statistics_desc: "Helfen uns zu verstehen, wie Besucher die Website nutzen (Reichweitenmessung).",
  cat_marketing: "Marketing & externe Medien",
  cat_marketing_desc: "Werbung, Remarketing und eingebettete Inhalte Dritter (z. B. YouTube, Google Maps), die Sie über Websites hinweg wiedererkennen können.",
  embedTitle: "Externer Inhalt: {name}",
  embedText: "Beim Laden werden Daten an {provider} übertragen{third}. Mit Klick auf „Inhalt laden“ willigen Sie dafür ein.",
  embedThird: ", auch in Länder außerhalb der EU",
  embedLoad: "Inhalt laden",
  embedAlways: "{name} immer erlauben",
};

export const en: Dict = {
  title: "Privacy settings",
  intro:
    "With your consent we store or read information on your device (cookies etc.) and process personal data for the following purposes:",
  recipients: "Services used: {count} ({names}).",
  thirdCountry: "Some services ({names}) also process data outside the EU/EEA, e.g. in the USA.",
  withdraw:
    "You can change or withdraw your choice at any time using the “Privacy settings” button at the bottom left. Without your consent these services stay disabled.",
  gpc: "Your browser sends a Global Privacy Control signal. Marketing therefore stays off unless you explicitly enable it in the settings.",
  acceptAll: "Accept all",
  rejectAll: "Reject all",
  settings: "Settings",
  save: "Save selection",
  back: "Back",
  close: "Close",
  privacy: "Privacy policy",
  imprint: "Imprint",
  reopen: "Open privacy settings",
  settingsTitle: "Customise settings",
  settingsIntro: "Choose the categories you consent to. Unselected categories stay disabled.",
  alwaysOn: "Always on",
  services: "Services",
  provider: "Provider",
  duration: "Storage duration",
  outsideEu: "Data processed outside the EU/EEA",
  cat_necessary: "Necessary",
  cat_necessary_desc: "Required to run the website, e.g. to store your privacy choice. Allowed without consent as strictly necessary.",
  cat_preferences: "Preferences",
  cat_preferences_desc: "Remember settings such as language or region beyond your visit.",
  cat_statistics: "Statistics",
  cat_statistics_desc: "Help us understand how visitors use the website (audience measurement).",
  cat_marketing: "Marketing & external media",
  cat_marketing_desc: "Advertising, remarketing and embedded third-party content (e.g. YouTube, Google Maps) that may recognise you across websites.",
  embedTitle: "External content: {name}",
  embedText: "Loading this sends data to {provider}{third}. By clicking “Load content” you consent to this.",
  embedThird: ", including to countries outside the EU",
  embedLoad: "Load content",
  embedAlways: "Always allow {name}",
};

export const DICTS: Record<string, Dict> = { de, en };

/** Pick a supported language: explicit > <html lang> > navigator.languages > "en". */
export function detectLang(explicit?: string | null): string {
  const candidates: string[] = [];
  if (explicit) candidates.push(explicit);
  if (typeof document !== "undefined" && document.documentElement.lang) candidates.push(document.documentElement.lang);
  if (typeof navigator !== "undefined") candidates.push(...(navigator.languages || []), navigator.language || "");
  for (const c of candidates) {
    const base = c.toLowerCase().split("-")[0] || "";
    if (DICTS[base]) return base;
  }
  return "en";
}

export function translator(lang: string, overrides?: Record<string, Record<string, string>>) {
  const dict: Dict = { ...(DICTS[lang] || en), ...(overrides?.[lang] || {}) };
  return (key: string, vars?: Record<string, string | number>): string =>
    (dict[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k] ?? ""));
}
