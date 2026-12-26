import { createLintStagedConfig } from "@dnbhq/lintstaged-config";
import type { Configuration } from "lint-staged";

const config: Configuration = createLintStagedConfig({
  secrets: { enabled: false },
  markdown: {
    configPath:
      "./node_modules/@dnbhq/markdownlint-config/.markdownlint-cli2.jsonc",
  },
  yaml: {
    enabled: true,
    configPath: ".yamllint.yml",
  },
  overrides: {
    ".github/workflows/**/*.y(a?)ml": ["zizmor --no-exit-codes"],
    // The check compares all files with each other, so it takes no file names.
    "{layouts/**/*.html,i18n/*.toml,data/ananke/localisation/*.json}": () =>
      "npm run i18n:check",
    "package-lock.json": [
      "lockfile-lint --path package-lock.json --validate-https --allowed-hosts npm",
    ],
  },
});

export default config;
