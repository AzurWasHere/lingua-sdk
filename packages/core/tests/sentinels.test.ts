import { describe, expect, it } from "vitest";
import {
  createTokenizer,
  exampleNumber,
  isTokensOnly,
  pluralCategories,
  protectTerms,
  restoreTokens,
  swapExampleNumber,
} from "../src/index";

describe("tokens", () => {
  const originals = ["{name}", "<b>"];

  it("restores tokens", () => {
    expect(restoreTokens("Hi [[0]] [[1]]", originals, "Hi [[0]] [[1]]")).toEqual({
      text: "Hi {name} <b>",
      ok: true,
    });
  });

  it("contains no letters, so no engine can translate or transliterate it", () => {
    const tokenizer = createTokenizer();
    const tokens = Array.from({ length: 12 }, (_, i) => tokenizer.token(String(i)));
    expect(tokens.slice(0, 2)).toEqual(["[[0]]", "[[1]]"]);
    expect(tokens.join("")).not.toMatch(/\p{L}/u);
  });

  it("is not affected by an engine that translates the old LNG sentinel", () => {
    // LibreTranslate en→es turned the acronym LNG (liquefied natural gas) into GNL.
    const libreEs = (text: string) =>
      text.replace(/LNG/gi, "GNL").replace("All rights reserved", "Todos los derechos reservados");
    expect(libreEs("© LNG0 Lingua")).toBe("© GNL0 Lingua");
    const tokenizer = createTokenizer();
    const segment = protectTerms("© 2026 Lingua. All rights reserved.", ["Lingua"], tokenizer);
    expect(segment).toBe("© 2026 [[0]]. All rights reserved.");
    expect(restoreTokens(libreEs(segment), tokenizer.originals, segment)).toEqual({
      text: "© 2026 Lingua. Todos los derechos reservados.",
      ok: true,
    });
  });

  it.each([
    ["fullwidth brackets and digits (ja)", "こんにちは［［０］］［［１］］"],
    ["Arabic-Indic digits and bidi marks (ar)", "مرحبا ‏[[٠]]‏ [[‎١‎]]"],
    ["Extended Arabic-Indic digits (fa)", "سلام [[۰]] [[۱]]"],
    ["inner spaces", "Hi [[ 0 ]] [ [1] ]"],
    ["one dropped bracket", "Hi [[0] [1]]"],
  ])("tolerates %s", (_, text) => {
    const restored = restoreTokens(text, originals, "Hi [[0]] [[1]]");
    expect(restored.ok).toBe(true);
    expect(restored.text).toContain("{name}");
    expect(restored.text).toContain("<b>");
    expect(restored.text).not.toMatch(/[[\]［］]/);
  });

  it("flags duplicates, missing and out-of-range tokens", () => {
    expect(restoreTokens("[[0]] [[0]] [[1]]", originals, "[[0]] [[1]]").ok).toBe(false);
    expect(restoreTokens("[[0]]", originals, "[[0]] [[1]]").ok).toBe(false);
    expect(restoreTokens("[[0]] [[1]] [[7]]", originals, "[[0]] [[1]]")).toEqual({
      text: "{name} <b> [[7]]",
      ok: false,
    });
  });

  it("protects terms longest first", () => {
    const tokenizer = createTokenizer();
    expect(protectTerms("Lingua API by Lingua", ["Lingua", "Lingua API"], tokenizer)).toBe(
      "[[0]] by [[1]]",
    );
    expect(tokenizer.originals).toEqual(["Lingua API", "Lingua"]);
    expect(createTokenizer().token("x")).toBe("[[0]]");
  });

  it("protects literal text that looks like a token", () => {
    const tokenizer = createTokenizer();
    const segment = protectTerms("See note [1], [[2] and [[3]]", [], tokenizer);
    expect(segment).toBe("See note [1], [[0]] and [[1]]");
    expect(
      restoreTokens("Siehe Anmerkung [1], [[0]] und [[1]]", tokenizer.originals, segment),
    ).toEqual({
      text: "Siehe Anmerkung [1], [[2] und [[3]]",
      ok: true,
    });
  });

  it("does not read a single-bracketed number as a token", () => {
    expect(restoreTokens("[1] item [[0]]", ["{x}"], "[1] item [[0]]")).toEqual({
      text: "[1] item {x}",
      ok: true,
    });
    expect(swapExampleNumber("[1] item", 1, "#")).toEqual({ text: "[#] item", ok: true });
  });

  it("flags a bracket the engine added around a token", () => {
    const sent = "© [[0]] [[1]]. All rights reserved.";
    // Reconstructed from a live libre run (ja).
    expect(restoreTokens("© [[0]]] [[[1]]]]。", ["{year}", "Lingua"], sent)).toEqual({
      text: "© {year}] [Lingua]]。",
      ok: false,
    });
    expect(restoreTokens("© ［[[0]] [[1]]。", ["{year}", "Lingua"], sent).ok).toBe(false);
  });

  it("flags a source bracket the engine moved next to a token", () => {
    // Counts balance: one `]` stays from the source `[1]`, one `[` now touches the token.
    expect(restoreTokens("ステップ 1] の [[[0]]", ["{total}"], "Step [1] of [[0]]")).toEqual({
      text: "ステップ 1] の [{total}",
      ok: false,
    });
  });

  it("flags lenticular brackets wrapped around a token", () => {
    expect(restoreTokens("こんにちは【[[0]]】", ["{name}"], "Hello [[0]]").ok).toBe(false);
    expect(restoreTokens("こんにちは 【 [[0]]", ["{name}"], "Hello [[0]]").ok).toBe(false);
  });

  it("allows a bracket that touched the token in the segment sent", () => {
    const sent = "Name: [[[0]]] and [[1]][[2]]";
    expect(restoreTokens("Nom : [[[0]]] et [[1]][[2]]", ["{a}", "<b>", "</b>"], sent)).toEqual({
      text: "Nom : [{a}] et <b></b>",
      ok: true,
    });
  });

  it("keeps a bracket the engine adds to a segment without tokens", () => {
    expect(restoreTokens("[es] Guarda tus cambios", [], "Save your changes")).toEqual({
      text: "[es] Guarda tus cambios",
      ok: true,
    });
  });

  it("allows brackets that the source literal text holds", () => {
    const sent = "Step [1] of [[0]]";
    expect(restoreTokens("ステップ ［1］ の [[0]]", ["{total}"], sent)).toEqual({
      text: "ステップ ［1］ の {total}",
      ok: true,
    });
  });

  it("recognizes token-only text", () => {
    expect(isTokensOnly(" [[0]] ［［１］］ ")).toBe(true);
    expect(isTokensOnly("")).toBe(true);
    expect(isTokensOnly("[[0]] items")).toBe(false);
  });
});

describe("plurals", () => {
  it("lists categories in canonical order", () => {
    expect(pluralCategories("ru")).toEqual(["one", "few", "many", "other"]);
    expect(pluralCategories("ja")).toEqual(["other"]);
    expect(pluralCategories("en", "ordinal")).toEqual(["one", "two", "few", "other"]);
  });

  it("picks example numbers", () => {
    expect(exampleNumber("ru", "few")).toBe(2);
    expect(exampleNumber("ru", "many")).toBe(5);
    expect(exampleNumber("ru", "other")).toBe(1.5);
    expect(exampleNumber("en", "one")).toBe(1);
    expect(exampleNumber("ar", "zero")).toBe(0);
    expect(exampleNumber("en", "other", "ordinal")).toBe(4);
    expect(() => exampleNumber("ja", "one")).toThrow(/one/);
  });

  it("swaps exactly one standalone occurrence", () => {
    expect(swapExampleNumber("5 items", 5, "#")).toEqual({ text: "# items", ok: true });
    expect(swapExampleNumber("I have 5.", 5, "#")).toEqual({ text: "I have #.", ok: true });
    expect(swapExampleNumber("1.5 items", 1.5, "#")).toEqual({ text: "# items", ok: true });
    expect(swapExampleNumber("15 items", 5, "#").ok).toBe(false);
    expect(swapExampleNumber("1.5 items", 5, "#").ok).toBe(false);
    expect(swapExampleNumber("1,5 items", 1, "#").ok).toBe(false);
    expect(swapExampleNumber("5 of 5", 5, "#")).toEqual({ text: "5 of 5", ok: false });
    expect(swapExampleNumber("five items", 5, "#").ok).toBe(false);
    expect(swapExampleNumber("[[5]] has 5", 5, "#")).toEqual({ text: "[[5]] has #", ok: true });
  });
});
