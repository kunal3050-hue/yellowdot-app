/**
 * i18n/index.js — translation setup (module 62).
 *
 * English is bundled with the app, so it is there on the first paint and is
 * what any missing string falls back to. Every other language is a separate
 * file per area ("namespace"), fetched only when someone switches to it — a
 * parent reading English never downloads Hindi, and the offline precache
 * (vite.config.js) stays the same size.
 *
 * Use it in a component:
 *   const { t } = useTranslation();          // "common" namespace
 *   t("language.title")
 *   const { t } = useTranslation("parent");  // the parent app's screens
 *   t("home.title")
 *   const { t } = useTranslation("staff");   // the staff phone app (loaded on first use)
 *
 * Switching language goes through applyLanguage(), never i18n.changeLanguage()
 * directly, so the page's lang attribute, the script font and the cached
 * choice all follow.
 */
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { BASE_LANGUAGE, isSupportedLanguage, languageInfo } from "./languages";
import enCommon from "./locales/en/common.json";
import enParent from "./locales/en/parent.json";
import enStaff from "./locales/en/staff.json";

// Every translation file, as a lazy import. The English ones are also in the
// bundle (above), so these are only ever fetched for the other languages.
const LOADERS = import.meta.glob("./locales/*/*.json");

const lazyBackend = {
  type: "backend",
  init() {},
  read(language, namespace, callback) {
    const load = LOADERS[`./locales/${language}/${namespace}.json`];
    if (!load) return callback(null, {});   // not translated yet → English fallback
    load().then(m => callback(null, m.default ?? m)).catch(err => callback(err, null));
  },
};

// The language last used on this device, so the splash and sign-in screens
// can show it before /api/auth/me answers. The server's answer wins after.
const STORAGE_KEY = "yd_language";

function cachedLanguage() {
  try {
    const code = window.localStorage.getItem(STORAGE_KEY);
    return isSupportedLanguage(code) ? code : BASE_LANGUAGE;
  } catch {
    return BASE_LANGUAGE;
  }
}

i18n
  .use(lazyBackend)
  .use(initReactI18next)
  .init({
    lng: cachedLanguage(),
    fallbackLng: BASE_LANGUAGE,
    supportedLngs: false,
    ns: ["common", "parent"],
    defaultNS: "common",
    // "staff" is not in `ns`: it loads the first time a staff screen asks for
    // it, so parents never download it.
    resources: { [BASE_LANGUAGE]: { common: enCommon, parent: enParent, staff: enStaff } },
    partialBundledLanguages: true,
    interpolation: { escapeValue: false },   // React already escapes
    react: { useSuspense: false },
    returnNull: false,
  });

const loadedFonts = new Set();

/**
 * Adds the stylesheet for a script's font, once. Same source as the app's own
 * font (Plus Jakarta Sans, global.css), and only for languages that need it.
 * The family is already in --yd-font, so the browser uses it for those
 * characters as soon as it arrives.
 */
export function ensureFont(family) {
  if (!family || loadedFonts.has(family) || typeof document === "undefined") return;
  loadedFonts.add(family);
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@400;500;600;700&display=swap`;
  link.dataset.ydFont = family;
  document.head.appendChild(link);
}

/** Show the app in `code`. Unknown codes show English. Resolves once loaded. */
export async function applyLanguage(code) {
  const lang = isSupportedLanguage(code) ? code : BASE_LANGUAGE;
  ensureFont(languageInfo(lang).font);
  if (typeof document !== "undefined") document.documentElement.lang = lang;
  try { window.localStorage.setItem(STORAGE_KEY, lang); } catch { /* private mode */ }
  if (i18n.language !== lang) await i18n.changeLanguage(lang);
  return lang;
}

// Match the page to the cached language straight away (lang attribute, font).
applyLanguage(i18n.language);

export default i18n;
