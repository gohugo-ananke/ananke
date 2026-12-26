---
applyTo: "layouts/**/*.html"
---

# Template changes

* Put user-visible strings in `i18n/*.toml`, with English source strings in `i18n/en.toml`, and read them with `lang.Translate` and an English fallback: `{{ lang.Translate "send" | compare.Default "Send" }}`. Use `npm run i18n:extract` and follow `scripts/localisation/README.md`.
* Record AI translations with `npm run i18n:translate -- <language> --record --machine`. Never record them as human translations or confirm them as a reviewer.
* Preserve progressive enhancement: controls that require JavaScript must remain hidden until the script enables them.
* Read `.agents/references/architecture.md` before changing rendering, extension hooks, or asset integration.
