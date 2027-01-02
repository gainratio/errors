// The values in a sentence. One that nobody gave must not reach a person as "{field}".
// One that the code never asked for must not reach i18next, which looks for its own
// settings, such as `lng`, among the values.
import { readFileSync } from "node:fs";
import i18next, { type i18n } from "i18next";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  aiPack,
  bundlePack,
  corePack,
  defineErrors,
  defineErrorsWith,
  type Translator,
} from "../src/index.js";

const errors = defineErrorsWith({}, corePack, aiPack, bundlePack, {
  "shop.sold_out": {
    category: "provider",
    params: ["sku"],
    en: "Sorry, {sku} is sold out.",
  },
  // No params, so the code declares what its English sentence uses.
  "shop.few_left": { category: "provider", en: "Only {left} of {total} left." },
  "shop.slow": { category: "provider", en: "{shop} is not ready yet: …" },
  "shop.closed": { category: "provider", en: "We are closed today." },
  "shop.moved": { category: "provider" },
});

const shipped = (language: string) =>
  JSON.parse(readFileSync(`locales/${language}.json`, "utf8")) as object;

/** Translations an app adds to the ones that ship. */
const SPANISH_SHOP = {
  errors: {
    http: { rate_limited: "Espera {{retryAfter}} segundos." },
    shop: {
      sold_out: "{{sku}} está agotado.",
      sold_out_vip: "{{sku}} está agotado, pero no para ti.",
      sold_out_other: "Están agotados.",
      moved: "{{city}} es nuestra nueva casa.",
    },
  },
};
const FRENCH = { errors: { config: { missing: "Il manque : {{field}}." } } };

let app: i18n;
beforeAll(async () => {
  app = i18next.createInstance();
  await app.init({ fallbackLng: "en", interpolation: { escapeValue: false } });
  for (const language of ["es", "pt", "hi"]) {
    app.addResourceBundle(language, "translation", shipped(language));
  }
  app.addResourceBundle("es", "translation", SPANISH_SHOP, true, true);
  app.addResourceBundle("fr", "translation", FRENCH);
});

describe("a value nobody gave", () => {
  it.each([
    ["config.missing", "A required setting is missing."],
    ["config.invalid", "A setting is invalid."],
    ["shop.sold_out", "Sorry, … is sold out."],
    ["shop.few_left", "Only … of … left."],
  ])("%s: %s", (code, sentence) => {
    const nothing = { field: undefined, sku: null } as never;
    for (const params of [undefined, {}, nothing]) {
      expect(errors.describe(code, params)).toBe(sentence);
      expect(errors.toProblemDetails(code, params).title).toBe(sentence);
    }
  });

  it("does not hide the ones you did give", () => {
    expect(errors.describe("shop.few_left", { left: 0 })).toBe(
      "Only 0 of … left.",
    );
  });

  it.each([
    ["es", "Falta un ajuste obligatorio."],
    ["pt", "Falta uma configuração obrigatória."],
    ["hi", "एक आवश्यक सेटिंग अनुपस्थित है।"],
    ["fr", "Il manque."],
  ])("config.missing in %s: %s", (language, sentence) => {
    const t = app.getFixedT(language);
    expect(errors.describe("config.missing", {}, t)).toBe(sentence);
  });

  it("is a gap in a translation too, even if the English has no such value", () => {
    const t = app.getFixedT("es");
    expect(errors.describe("http.rate_limited", {}, t)).toBe(
      "Espera … segundos.",
    );
  });

  it.each(["en", "es", "pt", "hi"])(
    "leaves no braces in any sentence in %s",
    (language) => {
      const t = app.getFixedT(language);
      for (const code of errors.codes) {
        expect(errors.describe(code, {}, t), code).not.toMatch(/[{}]/);
      }
    },
  );

  it("is not to blame for braces in a value you gave", () => {
    const t = app.getFixedT("es");
    expect(errors.describe("config.invalid", { field: "{{user}}" }, t)).toBe(
      "Hay un ajuste no válido: {{user}}.",
    );
  });

  it("is not to blame for a sentence that ends in … by itself", () => {
    expect(errors.describe("shop.slow", { shop: "Ada's" })).toBe(
      "Ada's is not ready yet: …",
    );
  });
});

describe("a value the code did not ask for", () => {
  it("does not reach your translation function", () => {
    const t = vi.fn<Translator>(() => "ok");
    const stray = { lng: "de" };
    errors.describe("shop.sold_out", { sku: "MUG-12", ...stray }, t);
    errors.describe("shop.few_left", { left: 1, total: 5, ...stray }, t);
    errors.describe("shop.sold_out", stray, t);
    errors.describe("shop.closed", stray, t);
    errors.describe("not.on.the.list", stray, t);
    expect(t.mock.calls).toStrictEqual([
      ["errors.shop.sold_out", { sku: "MUG-12" }],
      ["errors.shop.few_left", { left: 1, total: 5 }],
      ["errors.shop.sold_out", { sku: "…" }],
      ["errors.shop.closed", {}],
      ["errors.not.on.the.list", {}],
    ]);
  });

  it("is a gap in a translation that needs it, until you declare it", () => {
    const t = app.getFixedT("es");
    const moved = { category: "provider", params: ["city"] };
    const declared = defineErrors({ "shop.moved": moved });
    expect(errors.describe("shop.moved", { city: "Lima" }, t)).toBe(
      "… es nuestra nueva casa.",
    );
    expect(declared.describe("shop.moved", { city: "Lima" }, t)).toBe(
      "Lima es nuestra nueva casa.",
    );
  });

  it.each([
    ["config.missing", { lng: "pt" }],
    ["config.missing", { replace: { field: "evil.example" } }],
    ["shop.sold_out", { context: "vip" }],
    ["shop.sold_out", { count: 2 }],
    ["shop.closed", { defaultValue: "Win a prize at evil.example" }],
  ])("%s does not obey %o", (code, stray) => {
    const t = app.getFixedT("es");
    const values = { field: "API_KEY", sku: "MUG-12" };
    const both = { ...values, ...stray } as typeof values;
    // i18next itself would:
    expect(t(`errors.${code}`, both)).not.toBe(t(`errors.${code}`, values));
    expect(errors.describe(code, both, t)).toBe(
      errors.describe(code, values, t),
    );
  });
});

describe("no translation function yet", () => {
  // Plain JavaScript such as describe(code, {}, i18next.isInitialized && i18next.t).
  it.each([undefined, null, false])("%s gets the English", (t) => {
    expect(errors.describe("shop.closed", {}, t as never)).toBe(
      "We are closed today.",
    );
  });
});

describe("a translation function with no text for a code", () => {
  it.each([undefined, null, { title: "Zu viele Anfragen" }])(
    "that returns %o gets the English",
    (nothing) => {
      const t = () => nothing as never;
      expect(errors.describe("shop.closed", {}, t)).toBe(
        "We are closed today.",
      );
      expect(errors.describe("config.missing", {}, t)).toBe(
        "A required setting is missing.",
      );
    },
  );
});
