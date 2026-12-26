import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkTranslationBranch } from "../../.github/scripts/check-translation-branch.mjs";
import { selectValid } from "../../scripts/localisation/lib/ai.ts";
import {
  checkForms,
  hashForms,
  parseCatalogue,
  requiredCategories,
  setMessage,
} from "../../scripts/localisation/lib/catalogue.ts";
import {
  reconcile,
  summarise,
  translatedEntry,
} from "../../scripts/localisation/lib/status.ts";
import { scanTemplate } from "../../scripts/localisation/lib/templates.ts";

const scripts = fileURLToPath(
  new URL("../../scripts/localisation/", import.meta.url),
);

/** Runs `callback` with a small theme in a temporary directory. */
function withTheme(files, callback) {
  const root = mkdtempSync(join(tmpdir(), "ananke-i18n-"));
  try {
    for (const [name, content] of Object.entries({
      "scripts/localisation/ignore.json": "[]",
      ...files,
    })) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), content);
    }
    const read = (name) => readFileSync(join(root, name), "utf8");
    const run = (script, args = [], input = "") => {
      const result = spawnSync(
        process.execPath,
        [join(scripts, `${script}.ts`), ...args],
        {
          encoding: "utf8",
          input,
          env: { ...process.env, ANANKE_I18N_ROOT: root },
        },
      );
      return { status: result.status, output: result.stdout + result.stderr };
    };
    const write = (name, content) => writeFileSync(join(root, name), content);
    const record = (language) =>
      JSON.parse(read(`data/ananke/localisation/${language}.json`)).entries;
    callback({ root, read, run, write, record });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const strays = (source) =>
  scanTemplate(source).strays.map(({ place, text, automatic }) => [
    place,
    text,
    automatic,
  ]);

test("the scanner finds visible texts only", () => {
  assert.deepEqual(
    strays(`{{/* A comment with "Some Words" */}}<!-- Hidden words -->
<style>.a::before { content: "Not found"; }</style>
<p class="Some Class">{{ if .X }}Tom &amp; Jerry{{ end }}</p>
<a title="Go {{ .Title }}" data-title="No" href="{{ if gt 2 1 }}x{{ end }}">{{ .Title }} - </a>
<input type="submit" value="Send it"><input type="text" value="No text">
<script>x.textContent = "Done now"; y.className = "No text";</script>
{{ $x := printf "Share on %s" .Title }}{{ .Date.Format "January 2, 2006" }}
{{ warnf "This is a log message" }}{{ partials.Include "a.html" . }}`),
    [
      ["text", "Tom & Jerry", true],
      ["title", "Go {{ .Title }}", false],
      ["value", "Send it", true],
      ["script", "Done now", false],
      ["template string", "Share on %s", false],
    ],
  );
});

test("the scanner reads translation calls and their fallback", () => {
  assert.deepEqual(
    scanTemplate(
      '{{ lang.Translate "a" . }}\n{{ i18n "b" | compare.Default "Text b" }}{{ print (T "c") }}',
    ),
    {
      strays: [],
      calls: [
        { key: "a", line: 1 },
        { key: "b", line: 2, fallback: "Text b" },
        { key: "c", line: 2 },
      ],
    },
  );
});

test("a changed message keeps comments and other messages", () => {
  const source = `# Header\n[a]\n# Note\nother = "A"\n\n[b]\nother = "B"\n`;
  const changed = setMessage(source, "a", { one: 'Say "x"', other: "New" });
  assert.match(changed, /# Header[\s\S]*# Note/);
  assert.deepEqual(parseCatalogue(changed), {
    a: { one: 'Say "x"', other: "New" },
    b: { other: "B" },
  });
  assert.throws(
    () => setMessage('[a]\nother = """\nx\n"""\n', "a", { other: "New" }),
    /safely|Unexpected|toml/i,
  );
});

test("plural forms and placeholders follow the language and the source", () => {
  const source = { one: "One word", other: "{{ .Count }} words" };
  assert.deepEqual(requiredCategories("pl", source), [
    "one",
    "few",
    "many",
    "other",
  ]);
  assert.deepEqual(requiredCategories("ja", source), ["other"]);
  assert.deepEqual(requiredCategories("pl", { other: "x" }), ["other"]);
  const levels = (target) =>
    checkForms("de", "words", source, target).map(({ level }) => level);
  assert.deepEqual(levels({ one: "Ein Wort", other: "{{.Count}} Wörter" }), []);
  assert.deepEqual(levels({ one: "Ein Wort", other: "{{ .Cuont }}" }), [
    "error",
    "warning",
  ]);
});

test("the traffic light needs a person for green", () => {
  const english = { a: { other: "A" }, b: { other: "B" } };
  const target = { a: { other: "Ä" }, b: { other: "Bé" } };
  const light = (methodB, reviewer) => {
    const entries = {
      a: translatedEntry(english.a, target.a, "human", "anna"),
      b: {
        ...translatedEntry(english.b, target.b, methodB, "ben"),
        ...(reviewer ? { reviewer } : {}),
      },
    };
    const status = { language: "de", name: "German", entries };
    return summarise(reconcile(status, english, target).status).light;
  };
  assert.equal(light("human"), "green");
  assert.equal(light("ai"), "yellow");
  assert.equal(light("unknown"), "yellow");
  assert.equal(light("ai", "anna"), "green");
});

test("translations cannot contain template code", () => {
  const source = { other: "By {{ .Name }}" };
  const errors = (other) =>
    checkForms("de", "by", source, { other }).filter(
      ({ level }) => level === "error",
    ).length;
  assert.equal(errors("Von {{.Name}} {{- .Name -}}"), 0);
  for (const code of [
    '{{ printf "%s" .Site }}',
    "{{ .Name.Secret }}",
    "{{ .Name | len }}",
    '{{ "}" }}',
    "{{ .Name",
  ]) {
    assert.ok(errors(`Von {{ .Name }} ${code}`) > 0, code);
  }
  for (const toml of [
    '[by]\nOther = "Von"',
    '[by]\nother = "Von"\nleftDelim = "<%"',
    '[by.name]\nother = "Von"',
    '[[by]]\nother = "Von"',
  ]) {
    assert.throws(() => parseCatalogue(toml), /The message "by"/, toml);
  }
});

test("AI answers with other keys, forms, or placeholders are not used", () => {
  const request = {
    language: "de",
    english: {
      a: { other: "All {{ .Title }}" },
      b: { other: "B" },
      c: { one: "One", other: "{{ .Count }}" },
    },
    existing: {},
    keys: ["a", "b", "c"],
  };
  const item = (key, ...forms) => ({
    key,
    forms: forms.map(([category, text]) => ({ category, text })),
  });
  assert.deepEqual(
    selectValid(request, {
      translations: [
        item("a", ["other", "Alle"]),
        item("b", ["other", "Bé"]),
        item("c", ["other", "{{ .Count }}"]),
        item("d", ["other", "D"]),
      ],
    }),
    { b: { other: "Bé" } },
  );
  assert.deepEqual(selectValid(request, null), {});
});

test("extract, translate, review, and change a text", () => {
  withTheme(
    {
      "layouts/a.html": '<h1>\n  Hello "you"\n</h1><p>Send</p>\n',
      "i18n/en.toml": '[send]\nother = "Send"\n',
      "i18n/de.toml": '[send]\nother = "Senden"\n\n[helloYou]\nother = "Alt"\n',
    },
    ({ read, run, write, record }) => {
      const failed = run("sync", ["--check"]);
      assert.equal(failed.status, 1);
      assert.match(failed.output, /a\.html:2: stray text/);
      assert.match(failed.output, /de\/send: this translation has no current/);

      assert.equal(
        run("translate", ["de", "--record", "--machine", "--user", "ben"])
          .status,
        0,
      );
      assert.equal(run("extract").status, 0);
      assert.match(read("layouts/a.html"), /Hello "you"/);
      assert.equal(run("extract", ["--write"]).status, 0);
      // The old German key has another meaning, so the new text gets a new key.
      assert.equal(
        read("layouts/a.html"),
        '<h1>\n  {{ lang.Translate "helloYou2" | compare.Default `Hello "you"` }}\n</h1><p>{{ lang.Translate "send" | compare.Default "Send" }}</p>\n',
      );
      assert.equal(record("de").helloYou2.state, "missing");
      assert.equal(run("sync", ["--check"]).status, 0);

      run("translate", ["de", "--user", "anna"], "Hallo du\n");
      run("translate", ["de", "--review", "--user", "anna"], "c\n");
      assert.match(run("analyse").output, /green.*2 of 2.*100%/);
      const { method, translator, reviewer } = record("de").send;
      assert.deepEqual([method, translator, reviewer], ["ai", "ben", "anna"]);

      // A new English text makes the translation outdated.
      const english = read("i18n/en.toml").replace('"Send"', '"Send now"');
      write("i18n/en.toml", english);
      write(
        "layouts/a.html",
        read("layouts/a.html").replace('"Send"', '"Send now"'),
      );
      assert.match(run("sync", ["--check"]).output, /record is old/);
      assert.equal(run("sync").status, 0);
      assert.equal(record("de").send.state, "outdated");
      assert.match(run("analyse").output, /red.*1 of 2.*50%.*1 outdated/);
      assert.equal(run("sync", ["--unchanged", "send"]).status, 0);
      assert.match(run("analyse").output, /green/);

      // A changed translation loses the old review.
      write(
        "i18n/de.toml",
        read("i18n/de.toml").replace("Senden", "Abschicken"),
      );
      assert.equal(run("sync", ["--check"]).status, 1);
      run("translate", ["de", "--record", "--user", "carl"]);
      assert.equal(record("de").send.translator, "carl");
      assert.equal(record("de").send.reviewer, undefined);
      assert.equal(run("sync", ["--check"]).status, 0);
    },
  );
});

test("a new language starts with its first translation", () => {
  withTheme(
    {
      "layouts/a.html": '{{ lang.Translate "send" }}',
      "i18n/en.toml": '[send]\nother = "Send"\n',
    },
    ({ read, run }) => {
      assert.equal(
        run("translate", ["da", "--user", "anna"], "Send\n").status,
        0,
      );
      assert.equal(read("i18n/da.toml"), '[send]\nother = "Send"\n');
      assert.equal(run("sync", ["--check"]).status, 0);
      assert.equal(run("translate", ["../x", "--user", "anna"]).status, 1);
    },
  );
});

test("translations of another commit are recorded as data", () => {
  withTheme(
    {
      "layouts/a.html": '{{ lang.Translate "send" }}',
      "i18n/en.toml": '[send]\nother = "Send"\n',
      "i18n/de.toml": '[send]\nother = "Alt"\n',
    },
    ({ root, read, run, write, record }) => {
      const git = (...args) => {
        const result = spawnSync(
          "git",
          [
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@example.org",
            "-c",
            "commit.gpgsign=false",
            ...args,
          ],
          { cwd: root, encoding: "utf8" },
        );
        assert.equal(result.status, 0, result.stderr);
      };
      /** Commits files on a new branch, and returns to the main branch. */
      const branch = (name, files) => {
        git("switch", "-q", "-c", name, "base");
        for (const [file, content] of Object.entries(files)) {
          write(file, content);
        }
        git("add", ".");
        git("commit", "-q", "-m", name);
        git("switch", "-q", "main");
      };
      const recordBranch = (head, ...args) =>
        run("record-branch", ["--head", head, "--user", "anna", ...args]);

      run("translate", ["de", "--record", "--user", "ben"]);
      git("init", "-q", "-b", "main");
      git("add", ".");
      git("commit", "-q", "-m", "base");
      git("branch", "base");

      const german = '[send]\nother = "Senden"\n';
      branch("good", { "i18n/de.toml": german });
      const forged = JSON.parse(read("data/ananke/localisation/de.json"));
      Object.assign(forged.entries.send, {
        translator: "eve",
        reviewer: "ben",
        target: hashForms({ other: "Senden" }),
      });
      branch("forged", {
        "i18n/de.toml": german,
        "data/ananke/localisation/de.json": JSON.stringify(forged),
      });
      branch("new", { "i18n/da.toml": '[send]\nother = "Send"\n' });
      branch("code", { "i18n/de.toml": german, "layouts/a.html": "x" });
      branch("two", { "i18n/de.toml": german, "i18n/fr.toml": german });
      branch("english", { "i18n/en.toml": german });
      branch("broken", { "i18n/de.toml": '[send]\nother = "{{ .No }}"\n' });

      for (const [name, message] of [
        ["code", /also edits other files: layouts\/a\.html/],
        ["two", /one language file/],
        ["english", /English source/],
        ["--output=x", /./],
      ]) {
        const result = recordBranch(name);
        assert.equal(result.status, 1, name);
        assert.match(result.output, message);
        assert.match(read("i18n/de.toml"), /Alt/);
      }
      assert.equal(recordBranch("broken").status, 1);
      git("checkout", "-q", "--", ".");

      assert.equal(recordBranch("new").status, 0);
      assert.equal(record("da").send.translator, "anna");
      // Records in the other commit must not name a translator or reviewer.
      assert.equal(recordBranch("forged", "--machine").status, 0);
      assert.equal(record("de").send.translator, "anna");
      assert.equal(record("de").send.method, "ai");
      assert.equal(record("de").send.reviewer, undefined);
      git("checkout", "-q", "--", ".");

      assert.equal(recordBranch("good", "--machine").status, 0);
      assert.deepEqual(
        [record("de").send.translator, record("de").send.method],
        ["anna", "ai"],
      );
      assert.equal(run("sync", ["--check"]).status, 0);

      // A newer change on the main branch must not get lost.
      git("add", ".");
      git("commit", "-q", "-m", "newer");
      assert.match(recordBranch("good").output, /changed after this branch/);
    },
  );
});

test("a translation branch changes only its language", () => {
  const files = ["i18n/zh-tw.toml", "data/ananke/localisation/zh-tw.json"];
  assert.deepEqual(checkTranslationBranch("i18n/zh-tw-updates", files), []);
  assert.deepEqual(checkTranslationBranch("feat/x", ["layouts/a.html"]), []);
  assert.equal(checkTranslationBranch("i18n/de-updates", files).length, 2);
  assert.equal(checkTranslationBranch("i18n/german", files).length, 1);
  assert.equal(checkTranslationBranch("i18n/en-updates", files).length, 1);
});
