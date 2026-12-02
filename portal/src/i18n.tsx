// Arabic, French and English. The choice is remembered in this browser; Arabic switches the page to right-to-left.

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ar } from "./lang/ar";
import { en, type Key } from "./lang/en";
import { fr } from "./lang/fr";

export type Lang = "ar" | "fr" | "en";
/** A sentence, or plural forms picked by the number in {n}. */
export type Text = string | ({ other: string } & Partial<Record<Intl.LDMLPluralRule, string>>);
export type Vars = Record<string, string | number>;

export const languages: { code: Lang; name: string }[] = [
  { code: "ar", name: "العربية" },
  { code: "fr", name: "Français" },
  { code: "en", name: "English" },
];

const locales: Record<Lang, string> = { ar: "ar-MA", fr: "fr-MA", en: "en-GB" };
const dictionaries: Record<Lang, Record<Key, Text>> = { ar, fr, en };
const timeZone = "Africa/Casablanca";

export interface I18n {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: Key, vars?: Vars) => string;
  /** Formatters for chain timestamps, in seconds. */
  date: (seconds: number) => string;
  day: (seconds: number) => string;
  dateTime: (seconds: number) => string;
  clock: (date: Date) => string;
}

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem("lang");
    if (saved === "ar" || saved === "fr" || saved === "en") return saved;
  } catch {
    // Storage can be blocked; fall back to the browser's language.
  }
  const browser = navigator.language.slice(0, 2);
  return browser === "ar" || browser === "en" ? browser : "fr";
}

function translator(lang: Lang): Omit<I18n, "setLang"> {
  const locale = locales[lang];
  const plural = new Intl.PluralRules(locale);
  const seconds = (options: Intl.DateTimeFormatOptions) => {
    const format = new Intl.DateTimeFormat(locale, { timeZone, ...options });
    return (s: number) => format.format(new Date(s * 1000));
  };
  return {
    lang,
    t(key, vars = {}) {
      const entry = dictionaries[lang][key];
      const text = typeof entry === "string" ? entry : (entry[plural.select(Number(vars.n ?? 0))] ?? entry.other);
      return text.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? `{${name}}`));
    },
    date: seconds({ day: "2-digit", month: "short", year: "numeric" }),
    day: seconds({ day: "2-digit", month: "short" }),
    dateTime: seconds({ day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }),
    clock: (date) => date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", timeZone }),
  };
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState(initialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);

  const value = useMemo<I18n>(
    () => ({
      ...translator(lang),
      setLang(next) {
        setLangState(next);
        try {
          localStorage.setItem("lang", next);
        } catch {
          // Not remembered, but the page still switches.
        }
      },
    }),
    [lang],
  );

  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n() {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n needs an I18nProvider");
  return value;
}
