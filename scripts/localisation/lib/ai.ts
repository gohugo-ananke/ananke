/** Translates texts with the Claude API. */

import Anthropic from "@anthropic-ai/sdk";
import {
  type Catalogue,
  checkForms,
  type Forms,
  languageName,
  PLURAL_CATEGORIES,
  requiredCategories,
} from "./catalogue.ts";

const MODEL = "claude-opus-5-6";

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["translations"],
  properties: {
    translations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "forms"],
        properties: {
          key: { type: "string" },
          forms: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["category", "text"],
              properties: {
                category: { type: "string", enum: [...PLURAL_CATEGORIES] },
                text: { type: "string" },
              },
            },
          },
        },
      },
    },
  },
};

const SYSTEM = `You translate the interface texts of Ananke, a theme for websites made with Hugo. The texts are labels, buttons, and short messages for visitors of any kind of website.

* Use natural, neutral, and polite wording that is common on websites in the target language. Follow the tone, the form of address, and the terms of the existing translations.
* Copy placeholders such as {{ .Title }} exactly. Do not translate, add, or remove them. Move them where the grammar needs them.
* Placeholders can contain any word, so prefer wording that does not depend on its gender, number, or case.
* Return each requested key once, with exactly the requested plural categories (CLDR). The category "one" can use a word instead of {{ .Count }}.`;

export interface TranslationRequest {
  language: string;
  english: Catalogue;
  existing: Catalogue;
  keys: readonly string[];
}

/** Keeps only complete translations of requested texts with valid placeholders. */
export function selectValid(
  { language, english, keys }: TranslationRequest,
  answer: unknown,
): Catalogue {
  const result: Catalogue = {};
  const items = (answer as { translations?: unknown } | null)?.translations;
  if (!Array.isArray(items)) return result;
  for (const item of items as {
    key?: string;
    forms?: { category?: string; text?: string }[];
  }[]) {
    const key = item?.key ?? "";
    const source = english[key];
    if (!source || !keys.includes(key) || !Array.isArray(item.forms)) continue;
    const required = requiredCategories(language, source);
    const forms: Forms = {};
    for (const { category, text } of item.forms) {
      if (category && required.includes(category) && text?.trim()) {
        forms[category] = text.trim();
      }
    }
    const problems = checkForms(language, key, source, forms);
    if (required.every((category) => forms[category]) && !problems.length) {
      result[key] = forms;
    }
  }
  return result;
}

export async function translateWithClaude(
  request: TranslationRequest,
): Promise<Catalogue> {
  const { language, english, existing, keys } = request;
  const input = {
    target_language: `${languageName(language)} (${language})`,
    existing_translations: Object.fromEntries(
      Object.entries(existing)
        .filter(([key]) => english[key] && !keys.includes(key))
        .map(([key, forms]) => [
          key,
          { english: english[key], translation: forms },
        ]),
    ),
    texts_to_translate: keys.map((key) => ({
      key,
      english: english[key],
      plural_categories: requiredCategories(language, english[key] ?? {}),
    })),
  };

  const client = new Anthropic();
  const response = await client.beta.messages
    .stream({
      model: MODEL,
      max_tokens: 64_000,
      system: SYSTEM,
      output_config: {
        effort: "medium",
        format: { type: "json_schema", schema: SCHEMA },
      },
      // Another Claude model answers if a safety filter stops the request.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [{ role: "user", content: JSON.stringify(input, null, 2) }],
    })
    .finalMessage();
  if (response.stop_reason !== "end_turn") {
    throw new Error(`Claude gave no usable answer (${response.stop_reason}).`);
  }
  const text = response.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("");
  return selectValid(request, JSON.parse(text));
}
