# Localisation tools

These scripts find texts in the templates that are not translatable, add translations, and record who translated each text. The theme still uses [Hugo's normal translation files](https://gohugo.io/content-management/multilingual/#translation-of-strings) in `i18n/`. The scripts do not change how a site reads or overrides these texts.

To translate the theme into your language, start with [Translations in the contributing guide](../../CONTRIBUTING.md#translations).

| Command | Use |
| --- | --- |
| `npm run i18n:analyse` | Show the status of all languages. Add a language to list the texts that need work: `npm run i18n:analyse -- de`. |
| `npm run i18n:translate -- de` | Add, record, or review translations. |
| `npm run i18n:extract` | List stray texts in the templates. Add `-- --write` to move them to `i18n/en.toml`. |
| `npm run i18n:sync` | Update the records after a change of the English texts. |
| `npm run i18n:check` | Check that templates, translations, and records match. `npm run lint` and the CI run this command. |

The workflow [Record translations](../../.github/workflows/record-translations.yml) uses `record-branch.ts` to record the translations of a pull request that somebody made in the browser. See [Translate in the browser](../../CONTRIBUTING.md#translate-in-the-browser).

Each script explains its options with `--help`, for example `npm run i18n:translate -- --help`.

## Files

* `i18n/en.toml`: the English source texts.
* `i18n/<language>.toml`: the translations. Hugo reads these files.
* `data/ananke/localisation/<language>.json`: the record of each translation. The scripts write these files; do not edit them by hand. The documentation site reads them to show the [translation status](https://gohugo-ananke.github.io/documentation/help/translations/).
* `scripts/localisation/ignore.json`: texts in the templates that must stay as they are.

## Records

A record contains these fields:

| Field | Value |
| --- | --- |
| `state` | `translated`, `outdated` (the English text changed later), or `missing`. |
| `method` | `human`, `ai` (AI or other machine translation), or `unknown` (an old translation without reliable information). |
| `translator` | GitHub username of the person who translated the text or ran the translation tool. |
| `reviewer` | GitHub username of the person who checked a text that no person translated. |
| `source`, `target` | Fingerprints of the English text and the translation. They show when one of them changes. |

The status of a language has three levels:

* 🟢 **Green:** all texts are translated, and a person wrote or checked each one.
* 🟡 **Yellow:** all texts are translated, but some have only an AI translation or an unknown origin.
* 🔴 **Red:** some translations are missing or outdated.

## Add a text to a template

1. Write the English text in the template, and run `npm run i18n:extract`.
2. Run `npm run i18n:extract -- --write`. To set the key yourself, add `--text "Copy" --key copyCodeLabel`.
3. Commit the template, `i18n/en.toml`, and the changed records together. You do not need to add translations.

The script writes `{{ lang.Translate "copyCodeLabel" | compare.Default "Copy" }}`. Keep the English fallback: for a missing translation, Hugo uses the default language of the site, not English. Without the fallback, a site with another default language shows nothing. The check compares the fallback with `i18n/en.toml`.

### Texts that need a manual change

The script only lists texts that contain a template value or are inside code, because the correct change depends on the code. Add the text to `i18n/en.toml` with a placeholder, and give the value to the translation call:

```toml
[socialShare]
other = "Share on {{ .Name }}"
```

```go-html-template
{{ lang.Translate "socialShare" (dict "Name" $label) | compare.Default (fmt.Printf "Share on %s" $label) }}
```

Do not split a sentence into several texts, because the word order is different in other languages. For a text in a script, put the translation in a `data-` attribute and read it with JavaScript; see `data-copied` in `layouts/_markup/render-codeblock.html`. Then run `npm run i18n:sync`.

If a text must not be translated, for example a product name, add it to `ignore.json` with a reason:

```json
[
  { "file": "layouts/404.html", "text": "Ananke Theme", "reason": "Product name" }
]
```

The scan finds texts between HTML tags, in attributes such as `title`, `alt`, and `aria-label`, in simple script assignments, and in template strings that start with a capital letter and have more than one word. It cannot find every text, for example a single word in a template string. Check new templates yourself, too.

## Change a source text

1. Change the text in `i18n/en.toml`, and in the fallback in the template.
2. Run `npm run i18n:sync`. All translations of this text become outdated.
3. If the meaning is the same, for example after a spelling correction, run `npm run i18n:sync -- --unchanged <key>` instead. The translations then stay valid.

## Translate with AI

`npm run i18n:translate -- de --ai` translates all missing and outdated texts with Claude. It sends the English texts and the current translations of the language to the Anthropic API, and the owner of the API account pays for the request. Set `ANTHROPIC_API_KEY`, or sign in with `ant auth login` ([installation of the `ant` CLI](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)). The script rejects answers with wrong placeholders or plural forms, and records the others as `ai`.

You can also use any other tool: change `i18n/de.toml`, then run `npm run i18n:translate -- de --record --machine`.
