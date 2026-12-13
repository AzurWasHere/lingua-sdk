import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  LinguaApiError,
  type TranslateBatchParams,
  type TranslateBatchResult,
} from "@lingua-api/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  check,
  type FormatDriver,
  type LinguaConfig,
  type ProgressEvent,
  resolveConfig,
  translate,
} from "../src/index";

const fake = vi.hoisted(() => ({ driver: undefined as FormatDriver | undefined }));
vi.mock("../src/formats/index", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/formats/index")>();
  return {
    ...actual,
    getDriver: (name: Parameters<typeof actual.getDriver>[0]) =>
      fake.driver ?? actual.getDriver(name),
  };
});

type Engine = (text: string, target: string) => string;

function fakeClient(
  codes = ["en", "es", "fr", "pt"],
  engine: Engine = (text, target) => `(${target}) ${text}`,
) {
  return {
    translate: vi.fn(),
    translateBatch: vi.fn(
      async ({ texts, target }: TranslateBatchParams): Promise<TranslateBatchResult> => ({
        translations: texts.map((text) => ({
          text: engine(text, target),
          detected: "en",
          confidence: 1,
          engine: "libre",
          characters: text.length,
        })),
        engine: "libre",
        characters: texts.reduce((sum, text) => sum + text.length, 0),
        rateLimit: { limit: 10, remaining: 9, resetAt: 0, includedRemaining: 1000 },
      }),
    ),
    languages: vi.fn(async () => codes.map((code) => ({ code, name: code }))),
    batchSupported: true,
  };
}

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lingua-translate-"));
  fake.driver = undefined;
});
afterEach(() => rm(root, { recursive: true, force: true }));

const config = (
  extra: Partial<LinguaConfig> = {},
  env: NodeJS.ProcessEnv = { LINGUA_API_KEY: "test" },
) =>
  resolveConfig(
    { runtime: "next-intl", sourceLocale: "en", targetLocales: ["es", "fr"], ...extra },
    root,
    env,
  );
const put = async (file: string, data: unknown) => {
  await mkdir(dirname(join(root, file)), { recursive: true });
  await writeFile(join(root, file), JSON.stringify(data, null, 2));
};
const text = (file: string) => readFile(join(root, file), "utf8");
const json = async (file: string) => JSON.parse(await text(file));
const exists = (file: string) =>
  text(file).then(
    () => true,
    () => false,
  );
const textsSent = (client: ReturnType<typeof fakeClient>) =>
  client.translateBatch.mock.calls.map(([params]) => [params.target, params.texts]);

const source = { greeting: "Hello {name}", nav: { home: "Home" }, count: 3 };
const firstRun = async (extra: Partial<LinguaConfig> = {}) => {
  await put("messages/en.json", source);
  return translate({ config: config(extra), client: fakeClient() });
};

describe("translate", () => {
  it("writes target catalogs in source order and records the lockfile", async () => {
    const client = fakeClient();
    await put("messages/en.json", source);
    const report = await translate({ config: config(), client });

    expect(await text("messages/es.json")).toBe(
      `${JSON.stringify({ greeting: "(es) Hello {name}", nav: { home: "(es) Home" }, count: 3 }, null, 2)}\n`,
    );
    expect(await json("messages/fr.json")).toEqual({
      greeting: "(fr) Hello {name}",
      nav: { home: "(fr) Home" },
      count: 3,
    });
    expect(textsSent(client)).toEqual([
      ["es", ["Hello [[0]]", "Home"]],
      ["fr", ["Hello [[0]]", "Home"]],
    ]);
    const lock = await json("lingua.lock.json");
    expect(lock.entries["|/greeting"].targets.es).toEqual({
      source: "Hello {name}",
      text: "(es) Hello {name}",
      engine: "libre",
      manual: false,
    });
    expect(lock.entries["|/nav/home"].targets.fr.manual).toBe(false);
    expect(report.locales.map(({ translated }) => translated)).toEqual([2, 2]);
    expect(report).toMatchObject({ dryRun: false, requests: 2, characters: 30, warnings: [] });
  });

  it("reuses everything on a second run", async () => {
    await firstRun();
    const client = fakeClient();
    const report = await translate({ config: config(), client });
    expect(client.translateBatch).not.toHaveBeenCalled();
    expect(report.locales.map(({ reused, translated }) => [reused, translated])).toEqual([
      [2, 0],
      [2, 0],
    ]);
  });

  it("keeps hand edits and records them as manual", async () => {
    await firstRun();
    await put("messages/es.json", {
      greeting: "Hola {name}",
      nav: { home: "(es) Home" },
      count: 3,
    });
    const client = fakeClient();
    const report = await translate({ config: config(), client });

    expect(client.translateBatch).not.toHaveBeenCalled();
    expect((await json("messages/es.json")).greeting).toBe("Hola {name}");
    expect((await json("lingua.lock.json")).entries["|/greeting"].targets.es).toEqual({
      source: "Hello {name}",
      text: "Hola {name}",
      engine: "libre",
      manual: true,
    });
    expect(report.locales[0]).toMatchObject({ locale: "es", manual: 1, reused: 1 });
  });

  it("reports stale manual overrides and retranslates machine keys when the source changes", async () => {
    await firstRun();
    await put("messages/es.json", {
      greeting: "Hola {name}",
      nav: { home: "(es) Home" },
      count: 3,
    });
    await translate({ config: config(), client: fakeClient() });
    await put("messages/en.json", { ...source, greeting: "Hi {name}" });
    const client = fakeClient();
    const report = await translate({ config: config(), client });

    expect(textsSent(client)).toEqual([["fr", ["Hi [[0]]"]]]);
    expect(report.locales[0]?.staleManual).toEqual(["|/greeting"]);
    expect((await json("messages/es.json")).greeting).toBe("Hola {name}");
    expect((await json("messages/fr.json")).greeting).toBe("(fr) Hi {name}");
  });

  it("prunes removed keys from catalogs and lockfile", async () => {
    await firstRun();
    await put("messages/en.json", { greeting: source.greeting, count: 3 });
    const report = await translate({ config: config(), client: fakeClient() });

    expect(await json("messages/es.json")).toEqual({ greeting: "(es) Hello {name}", count: 3 });
    expect(await json("messages/fr.json")).toEqual({ greeting: "(fr) Hello {name}", count: 3 });
    expect((await json("lingua.lock.json")).entries["|/nav/home"]).toBeUndefined();
    expect(report.locales[0]).toMatchObject({ pruned: ["|/nav/home"], prunedManual: [] });
  });

  it("keeps unused keys at the end with keepUnused", async () => {
    await firstRun();
    await put("messages/en.json", { greeting: source.greeting, count: 3 });
    await translate({ config: config(), client: fakeClient(), keepUnused: true });

    expect(await text("messages/es.json")).toBe(
      `${JSON.stringify({ greeting: "(es) Hello {name}", count: 3, nav: { home: "(es) Home" } }, null, 2)}\n`,
    );
    expect((await json("lingua.lock.json")).entries["|/nav/home"]).toBeDefined();
  });

  it("dry run calls nothing and writes nothing", async () => {
    await put("messages/en.json", source);
    const client = fakeClient();
    const report = await translate({ config: config(), client, dryRun: true });

    expect(client.languages).not.toHaveBeenCalled();
    expect(client.translateBatch).not.toHaveBeenCalled();
    expect(report.characters).toBe(("Hello [[0]]".length + "Home".length) * 2);
    expect(report.locales.map(({ translated }) => translated)).toEqual([2, 2]);
    expect(await exists("messages/es.json")).toBe(false);
    expect(await exists("lingua.lock.json")).toBe(false);
  });

  it("force retranslates machine keys only", async () => {
    await firstRun();
    await put("messages/es.json", {
      greeting: "Hola {name}",
      nav: { home: "(es) Home" },
      count: 3,
    });
    const client = fakeClient();
    await translate({ config: config(), client, force: true });

    expect(textsSent(client)).toEqual([
      ["es", ["Home"]],
      ["fr", ["Hello [[0]]", "Home"]],
    ]);
    expect((await json("messages/es.json")).greeting).toBe("Hola {name}");
  });

  it("rejects unsupported locales before translating", async () => {
    await put("messages/en.json", source);
    const client = fakeClient(["en", "es"]);
    await expect(translate({ config: config(), client })).rejects.toMatchObject({
      code: "config",
      message: expect.stringContaining("fr"),
    });
    expect(client.translateBatch).not.toHaveBeenCalled();
  });

  it("requires an API key unless dry run", async () => {
    await put("messages/en.json", source);
    await expect(translate({ config: config({}, {}) })).rejects.toMatchObject({
      code: "auth",
      message: expect.stringContaining("LINGUA_API_KEY"),
    });
    await expect(translate({ config: config({}, {}), dryRun: true })).resolves.toBeDefined();
  });

  it("persists completed batches before rethrowing a failure", async () => {
    const keys = Array.from({ length: 150 }, (_, i) => [`k${i}`, `Text ${i}`] as const);
    await put("messages/en.json", Object.fromEntries(keys));
    const client = fakeClient();
    const ok = client.translateBatch.getMockImplementation();
    client.translateBatch
      .mockImplementationOnce(ok as NonNullable<typeof ok>)
      .mockRejectedValueOnce(
        new LinguaApiError({ status: 402, code: "quota_exceeded", message: "x" }),
      );

    await expect(translate({ config: config(), client })).rejects.toMatchObject({
      code: "quota_exceeded",
    });
    const es = await json("messages/es.json");
    expect(Object.keys(es)).toHaveLength(100);
    expect(es.k99).toBe("(es) Text 99");
    expect(es.k100).toBeUndefined();
    const lock = await json("lingua.lock.json");
    expect(Object.keys(lock.entries)).toHaveLength(100);
    expect(lock.entries["|/k0"].targets.es.text).toBe("(es) Text 0");
  });

  it("runs a second round for driver fallbacks", async () => {
    fake.driver = {
      name: "icu",
      planTargets: (entries) =>
        entries.map(({ path, value }) => ({ path, sourcePath: path, source: value })),
      prepare: (message) => ({
        segments: [message],
        restore: ([translated]) => ({
          text: translated ?? "",
          needsReview: true,
          fallback: {
            segments: [`frag ${message}`],
            restore: ([fragment]) => ({ text: `fb:${fragment}`, needsReview: true }),
          },
        }),
      }),
    };
    await put("messages/en.json", { a: "Hello" });
    const client = fakeClient();
    const report = await translate({ config: config(), client, locales: ["es"] });

    expect(textsSent(client)).toEqual([
      ["es", ["Hello"]],
      ["es", ["frag Hello"]],
    ]);
    expect(await json("messages/es.json")).toEqual({ a: "fb:(es) frag Hello" });
    expect((await json("lingua.lock.json")).entries["|/a"].targets.es).toMatchObject({
      text: "fb:(es) frag Hello",
      needsReview: true,
    });
    expect(report.locales[0]?.needsReview).toEqual(["|/a"]);
  });

  it("writes every namespace for {ns} patterns", async () => {
    await put("locales/en/common.json", { hi: "Hi" });
    await put("locales/en/auth.json", { login: "Log in" });
    await translate({
      config: config({ catalog: { pattern: "locales/{locale}/{ns}.json" } }),
      client: fakeClient(),
    });

    expect(await json("locales/es/common.json")).toEqual({ hi: "(es) Hi" });
    expect(await json("locales/fr/auth.json")).toEqual({ login: "(fr) Log in" });
    expect(Object.keys((await json("lingua.lock.json")).entries)).toEqual([
      "auth|/login",
      "common|/hi",
    ]);
  });

  it("does not send token-only segments", async () => {
    await put("messages/en.json", { only: "{name}", hi: "Hi" });
    const client = fakeClient();
    await translate({ config: config(), client, locales: ["es"] });

    expect(textsSent(client)).toEqual([["es", ["Hi"]]]);
    expect(await json("messages/es.json")).toEqual({ only: "{name}", hi: "(es) Hi" });
  });

  it("reports progress and the included quota", async () => {
    await put("messages/en.json", source);
    const events: ProgressEvent[] = [];
    const report = await translate({
      config: config(),
      client: fakeClient(),
      onProgress: (event) => events.push(event),
    });

    expect(events.map(({ type }) => type)).toEqual([
      "locale-start",
      "batch",
      "locale-done",
      "locale-start",
      "batch",
      "locale-done",
    ]);
    expect(events[0]).toEqual({
      type: "locale-start",
      locale: "es",
      toTranslate: 2,
      characters: 15,
    });
    expect(report.includedRemaining).toBe(1000);
  });
});

describe("translate: sentinel tokens through engine stubs", () => {
  const terms = ["Lingua", "LibreTranslate", "DeepL"];
  const messages = {
    copy: "© {year} Lingua. All rights reserved.",
    engines: "Use the <b>LibreTranslate</b> and DeepL engines, {name}.",
  };
  const COPY = "© [[0]] [[1]]. All rights reserved.";
  const ENGINES = "Use the [[1]][[0]][[2]] and [[3]] engines, [[4]].";
  const RLM = "\u200F";
  // What a libre-like engine returns for each segment: fullwidth tokens without spaces in ja,
  // Arabic-Indic digits wrapped in RLM marks in ar.
  const replies: Record<string, Record<string, string>> = {
    es: {
      [COPY]: "© [[0]] [[1]]. Todos los derechos reservados.",
      [ENGINES]: "Usa los motores [[1]][[0]][[2]] y [[3]], [[4]].",
    },
    ja: {
      [COPY]: "©［［０］］［［１］］。無断転載を禁じます。",
      [ENGINES]:
        "［［４］］さん、［［１］］［［０］］［［２］］と［［３］］のエンジンを使ってください。",
    },
    ar: {
      [COPY]: `© ${RLM}[[٠]]${RLM} ${RLM}[[١]]${RLM}. جميع الحقوق محفوظة.`,
      [ENGINES]: `استخدم محركي ${RLM}[[١]][[٠]][[٢]]${RLM} و${RLM}[[٣]]${RLM} يا ${RLM}[[٤]]${RLM}.`,
    },
  };
  // LibreTranslate en→es translated the old sentinel's acronym: LNG0 came back as GNL0. The stub
  // applies that rewrite to what it receives, so a segment holding LNG would miss its reply.
  const libre: Engine = (text, target) => {
    const reply = replies[target]?.[text.replace(/LNG/g, "GNL")];
    if (reply === undefined) throw new Error(`unexpected segment for ${target}: ${text}`);
    return reply;
  };

  it.each([
    [
      "es",
      {
        copy: "© {year} Lingua. Todos los derechos reservados.",
        engines: "Usa los motores <b>LibreTranslate</b> y DeepL, {name}.",
      },
    ],
    [
      "ja",
      {
        copy: "©{year}Lingua。無断転載を禁じます。",
        engines: "{name}さん、<b>LibreTranslate</b>とDeepLのエンジンを使ってください。",
      },
    ],
    [
      "ar",
      {
        copy: `© ${RLM}{year}${RLM} ${RLM}Lingua${RLM}. جميع الحقوق محفوظة.`,
        engines: `استخدم محركي ${RLM}<b>LibreTranslate</b>${RLM} و${RLM}DeepL${RLM} يا ${RLM}{name}${RLM}.`,
      },
    ],
  ])("keeps placeholders, tags and terms intact in %s", async (locale, expected) => {
    await put("messages/en.json", messages);
    const client = fakeClient(["en", locale], libre);
    const report = await translate({
      config: config({ targetLocales: [locale], doNotTranslate: terms }),
      client,
    });

    expect(textsSent(client)).toEqual([[locale, [COPY, ENGINES]]]);
    expect(await json(`messages/${locale}.json`)).toEqual(expected);
    expect(report.locales[0]).toMatchObject({ translated: 2, needsReview: [], keptSource: [] });
    const lock = await json("lingua.lock.json");
    expect(lock.entries["|/copy"].targets[locale].needsReview).toBeUndefined();
    expect(lock.entries["|/engines"].targets[locale].needsReview).toBeUndefined();
  });

  it("does not flag a per-fragment fallback that restored every token", async () => {
    await put("messages/en.json", { hi: "Hello {name}, welcome to <b>our site</b>" });
    let calls = 0;
    // The first pass loses a token; the fallback fragments hold no tokens to lose.
    const client = fakeClient(["en", "es"], (text) =>
      calls++ === 0 ? text.replace("[[0]]", "") : `ES ${text}`,
    );
    const report = await translate({ config: config({ targetLocales: ["es"] }), client });

    expect(textsSent(client)).toEqual([
      ["es", ["Hello [[0]], welcome to [[1]]our site[[2]]"]],
      ["es", ["Hello", ", welcome to", "our site"]],
    ]);
    expect((await json("messages/es.json")).hi).toBe(
      "ES Hello {name}ES , welcome to <b>ES our site</b>",
    );
    expect(report.locales[0]).toMatchObject({ translated: 1, needsReview: [], keptSource: [] });
    expect((await json("lingua.lock.json")).entries["|/hi"].targets.es.needsReview).toBeUndefined();
  });

  it.each([
    ["drops", (text: string) => text.replace(/\[\[\d+\]\]/g, "")],
    ["duplicates", (text: string) => text.replace(/\[\[\d+\]\]/g, "$& $&")],
    ["alters", (text: string) => text.replace(/\[\[(\d+)\]\]/g, "GNL$1")],
  ])("keeps the source text when the engine %s a token", async (_, engine) => {
    await put("messages/en.json", { copy: messages.copy, plain: "Home" });
    const client = fakeClient(["en", "es"], (text) => `ES ${engine(text)}`);
    const report = await translate({
      config: config({ targetLocales: ["es"], doNotTranslate: terms }),
      client,
    });

    // The first pass and the per-fragment fallback both lost the Lingua token.
    expect(textsSent(client)).toEqual([
      ["es", [COPY, "Home"]],
      ["es", ["©", "[[0]]. All rights reserved."]],
    ]);
    expect(await json("messages/es.json")).toEqual({ copy: messages.copy, plain: "ES Home" });
    expect(await text("messages/es.json")).not.toMatch(/\[\[|GNL/);
    expect((await json("lingua.lock.json")).entries["|/copy"].targets.es).toEqual({
      source: messages.copy,
      text: messages.copy,
      engine: "libre",
      manual: false,
      needsReview: true,
    });
    expect(report.locales[0]).toMatchObject({
      translated: 1,
      needsReview: [],
      keptSource: ["|/copy"],
    });
    const checked = await check({ config: config({ targetLocales: ["es"] }) });
    expect(checked.issues).toEqual([
      expect.objectContaining({ kind: "needs-review", key: "|/copy" }),
    ]);
  });

  it("retranslates entries flagged by the old sentinel cleanly with force", async () => {
    const damaged = "© {year} GNL0. Todos los derechos reservados.";
    await put("messages/en.json", { copy: messages.copy });
    await put("messages/es.json", { copy: damaged });
    await put("lingua.lock.json", {
      version: 1,
      entries: {
        "|/copy": {
          targets: {
            es: {
              source: messages.copy,
              text: damaged,
              engine: "libre",
              manual: false,
              needsReview: true,
            },
          },
        },
      },
    });
    const cfg = config({ targetLocales: ["es"], doNotTranslate: terms });

    const plain = fakeClient(["en", "es"], libre);
    await translate({ config: cfg, client: plain });
    expect(plain.translateBatch).not.toHaveBeenCalled();
    expect((await check({ config: cfg })).issues).toEqual([
      expect.objectContaining({ kind: "needs-review", key: "|/copy" }),
    ]);

    const forced = fakeClient(["en", "es"], libre);
    const report = await translate({ config: cfg, client: forced, force: true });
    expect(textsSent(forced)).toEqual([["es", [COPY]]]);
    expect(await json("messages/es.json")).toEqual({
      copy: "© {year} Lingua. Todos los derechos reservados.",
    });
    expect(report.locales[0]).toMatchObject({ translated: 1, needsReview: [], keptSource: [] });
    expect((await json("lingua.lock.json")).entries["|/copy"].targets.es).toEqual({
      source: messages.copy,
      text: "© {year} Lingua. Todos los derechos reservados.",
      engine: "libre",
      manual: false,
    });
    expect(await check({ config: cfg })).toMatchObject({ ok: true, issues: [] });
  });
});

describe("translate: brackets an engine adds around tokens", () => {
  const terms = ["Lingua", "LibreTranslate", "DeepL"];
  const source = {
    footer: { copyright: "© {year} Lingua. All rights reserved." },
    engines: {
      choose: "Choose between the LibreTranslate and DeepL engines in your project settings.",
    },
    billing: {
      retention:
        "<b>Usage records</b> are retained for 13 months to support billing disputes, then deleted automatically.",
      metering:
        "Metering counts the characters of the <code>input text</code> (Unicode code points), per request.",
    },
    greeting: "Hello {name}, welcome to <strong>Lingua</strong>!",
  };
  const COPYRIGHT = "© [[0]] [[1]]. All rights reserved.";
  const CHOOSE = "Choose between the [[0]] and [[1]] engines in your project settings.";
  const RETENTION =
    "[[0]]Usage records[[1]] are retained for 13 months to support billing disputes, then deleted automatically.";
  const METERING =
    "Metering counts the characters of the [[0]]input text[[1]] (Unicode code points), per request.";
  const GREETING = "Hello [[0]], welcome to [[2]][[1]][[3]]!";
  const RETENTION_REST =
    "are retained for 13 months to support billing disputes, then deleted automatically.";
  // First-pass replies are reconstructed from a live libre run: each placeholder in the damaged
  // catalog value was put back as its token. Fallback replies to the literal fragments are made up.
  const replies: Record<string, Record<string, string>> = {
    ja: {
      [COPYRIGHT]: "© [[0]]] [[[1]]]]。 お問い合わせ.",
      [CHOOSE]: "[[[0]]と[[[1]]]のエンジンをプロジェクト設定で選択します.",
      [RETENTION]:
        "[[0]] 利用記録[[[1]]]] は、請求紛争を解決するために13ヶ月間保持され、自動的に削除されます.",
      [METERING]:
        "[[[0]]]の入力テキスト[[[[1]]]の文字(Unicodeのコードポイント)を、リクエストごとにカウントします.",
      [GREETING]: "[[[0]]], [[2]][[1]][[3]]]へようこそ!",
      "©": "©",
      "[[0]]. All rights reserved.": "[[[0]]]。 無断転載を禁じます。",
      "Usage records": "利用記録",
      [RETENTION_REST]: "は、請求紛争に備えて13か月間保持され、その後自動的に削除されます。",
      "Metering counts the characters of the": "計測では次の文字数を数えます:",
      "input text": "入力テキスト",
      "(Unicode code points), per request.": "(Unicodeコードポイント)、リクエストごと。",
      Hello: "こんにちは",
      ", welcome to": "、ようこそ",
      "!": "!",
    },
    ar: {
      [COPYRIGHT]: "© [[0]] [[1]]. جميع الحقوق محجوزة.",
      [CHOOSE]: "اختر بين محركي [[0]] و[[1]] في إعدادات مشروعك.",
      [RETENTION]:
        "[[0]]] يُحتفظ بسجلات الاستخدام [[1]] لمدة 13 شهراً لدعم منازعات الفواتير، ثم تُحذف تلقائياً.",
      [METERING]: "يحسب القياس أحرف [[0]]نص الإدخال[[1]] (نقاط رموز Unicode) لكل طلب.",
      [GREETING]: "مرحبا [[0]]، مرحبا بكم في [[2]][[1]][[3]]!",
      "Usage records": "سجلات الاستخدام",
      [RETENTION_REST]: "يُحتفظ بها لمدة 13 شهراً لدعم منازعات الفواتير، ثم تُحذف تلقائياً.",
    },
  };
  const libre: Engine = (text, target) => {
    const reply = replies[target]?.[text];
    if (reply === undefined) throw new Error(`unexpected segment for ${target}: ${text}`);
    return reply;
  };
  const values = (catalog: unknown): string[] =>
    typeof catalog === "string" ? [catalog] : Object.values(catalog as object).flatMap(values);

  it.each([
    ["ja", ["|/engines/choose", "|/footer/copyright"]],
    ["ar", []],
  ])("never writes an added bracket in %s", async (locale, kept) => {
    await put("messages/en.json", source);
    const cfg = config({ targetLocales: [locale], doNotTranslate: terms });
    const report = await translate({ config: cfg, client: fakeClient(["en", locale], libre) });

    const catalog = await json(`messages/${locale}.json`);
    expect(values(catalog).filter((value) => /[[\]［］]/.test(value))).toEqual([]);
    expect([...(report.locales[0]?.keptSource ?? [])].sort()).toEqual(kept);
    expect(report.locales[0]?.needsReview).toEqual([]);
    for (const key of kept) {
      const pointer = key.slice(1).split("/").slice(1);
      const value = pointer.reduce<unknown>(
        (node, part) => (node as Record<string, unknown>)[part],
        catalog,
      );
      const original = pointer.reduce<unknown>(
        (node, part) => (node as Record<string, unknown>)[part],
        source,
      );
      expect(value).toBe(original);
    }
    const checked = await check({ config: cfg });
    expect(checked.issues.map(({ kind, key }) => [kind, key]).sort()).toEqual(
      kept.map((key) => ["needs-review", key]),
    );
  });

  it("restores the damaged ja messages cleanly through the per-fragment fallback", async () => {
    await put("messages/en.json", source);
    await translate({
      config: config({ targetLocales: ["ja"], doNotTranslate: terms }),
      client: fakeClient(["en", "ja"], libre),
    });

    const ja = await json("messages/ja.json");
    expect(ja.greeting).toBe("こんにちは {name}、ようこそ <strong>Lingua</strong>!");
    expect(ja.billing.metering).toBe(
      "計測では次の文字数を数えます: <code>入力テキスト</code> (Unicodeコードポイント)、リクエストごと。",
    );
    expect(ja.billing.retention).toBe(
      "<b>利用記録</b> は、請求紛争に備えて13か月間保持され、その後自動的に削除されます。",
    );
  });
});
