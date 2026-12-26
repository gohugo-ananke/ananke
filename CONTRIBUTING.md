# Contributing to Ananke

Thanks for helping improve Ananke. This document describes the current contribution workflow for this repository.

* [Ways to contribute](#ways-to-contribute)
* [Release process](#release-process)
* [Before you start](#before-you-start)
* [Reporting bugs and requesting features](#reporting-bugs-and-requesting-features)
* [Branch strategy](#branch-strategy)
  * [Long-lived branches](#long-lived-branches)
  * [Branch naming](#branch-naming)
* [Tests](#tests)
* [Pull request workflow](#pull-request-workflow)
* [Circumventing git hooks](#circumventing-git-hooks)
* [Documentation contributions](#documentation-contributions)
  * [Documentation obligations](#documentation-obligations)
* [Attribution](#attribution)
* [License](#license)

## Ways to contribute

* Report bugs
* Suggest enhancements
* Improve documentation
* Improve templates, styles, or assets
* Improve translations in `i18n/*.toml`

## Release process

The project follows a structured release workflow based on conventional commits, staging branches, and automated versioning.

For details, see [Branch Strategy](#branch-strategy). A stable release takes two commands on `main`:

1. `npm run promote` pushes `development` to `main` as a fast-forward. It stops if the CI checks of the `development` head are missing, still running, or failed, or if a fast-forward is not possible. Use `npm run promote -- --dry-run` to see what it would do. An open promotion pull request from `development` to `main` is marked as merged automatically.
2. `npm run release` creates the release. First, it runs `npm run release:check`: linting, the quickstart and feature tests, the coverage gate, and a full build of the test site with HTML and link checks. If a check fails, the release stops before it changes a file or creates a commit or tag. Pre-releases with `npm run release:pre` run the same checks. These checks need `yamllint` and `lychee`; see [the test guide](tests/README.md). After a stable release, it runs `npm run promote -- --sync-development`, which pushes the release commit to `development` as a fast-forward. This push needs a role that can bypass the rules of `development`, because the new commit has no CI result yet.

Do not use GitHub's "Rebase and merge" for promotions. It creates new commits on `main`, and `development` then needs a force-push to match `main` again.

Publish a stable theme release from `main` before publishing the matching documentation. The documentation production build resolves the latest stable theme without changing its checked-in dependency files; preview builds can select an unreleased ref. Follow the [release and publication order](https://gohugo-ananke.github.io/documentation/help/development/#release-and-publication-order), and confirm the resolved theme version in the documentation build log.

When a stable release is published, the workflow `.github/workflows/template-update-dispatch.yml` starts two workflows in `template-hugo-mod` and `template-git-submod`: "Update Ananke release" commits the new version, and "Hugo latest build watch" builds the site with it. The build check runs separately from the update, so it does not stop the update. If it finds a problem, it creates an issue in this repository, but the workflow run itself still passes. The dispatch skips pre-releases. For the Hugo Module template, it first waits until `proxy.golang.org` lists the new tag (up to 40 minutes). It needs the repository secret `ANANKE_TEMPLATE_DISPATCH_TOKEN`: a fine-grained personal access token with access to only the two template repositories and the permission "Actions: read and write". Renew this token before it expires, because the workflow cannot start the template updates without it. The expiry date and the renewal steps are in [Renew the template dispatch token](.github/TEMPLATE_DISPATCH_TOKEN.md). The daily schedule of the update workflow stays as a backup. To run the dispatch again, for example after you renew the token, start the workflow manually; it uses the latest stable release.

## Before you start

1. Use a compatible Hugo version (see [`config/_default/module.toml`](https://github.com/gohugo-ananke/ananke/blob/main/config/_default/module.toml) for the current state).
2. Install dependencies:

```bash
npm install
```

1. Run a local preview via `npm run` instead of just calling `hugo server`:

```bash
npm run dev
```

 This runs the sibling `documentation/` site with the local Ananke working tree. Keep both repositories next to each other, install the documentation dependencies, and use Node.js 22.18 or later. The calling repository stays on its branch: `main` selects the companion's `main`, `development` selects `development`, and other named branches select the same local branch in the companion when it exists. Otherwise, they select `development`. The launcher prints both branches and any switch it makes, and stops if the companion needs switching but has uncommitted or untracked changes (excluding `scratch/`). Stop the server before selecting another branch pair. You can run the same command from either repository; see the [documentation development guide](https://github.com/gohugo-ananke/documentation#running-locally).

1. Follow the coding style and format commit messages as described in the conventional commits specification (for example: `docs: add troubleshooting section` or `fix: correct hero image path`).

2. Make sure to install git hooks for linting and testing before you push changes:

```bash
npm run prepare
```

 This command is run automatically after `npm install` but you can run it manually to set up hooks in an existing clone or update changed hooks. It uses `simple-git-hooks` to install a commit hook that runs `lint-staged`, which lints only the staged files: Biome for JavaScript, TypeScript, and JSON, markdownlint for Markdown, yamllint for YAML, zizmor for workflows, and lockfile-lint for `package-lock.json`. Install [yamllint](https://yamllint.readthedocs.io/) and [zizmor](https://docs.zizmor.sh/) locally, for example with `pipx install yamllint zizmor`.

## Reporting bugs and requesting features

* Open bugs in [GitHub Issues](https://github.com/gohugo-ananke/ananke/issues).
* Start feature or idea discussions in [GitHub Discussions](https://github.com/gohugo-ananke/ananke/discussions).
* Include clear reproduction steps, expected behaviour, actual behaviour, and versions (`hugo version`, OS, browser if relevant).

## Branch strategy

```mermaid
flowchart LR
 feature["feature/*, fix/*, docs/*, refactor/*"] --> development
 development --> main
 main --> development
```

This repository uses a linear branch model. `main` and `development` MUST share the same commits: `main` only moves forward to commits that are already on `development`, and `development` only receives release commits from `main` as fast-forwards. Merge commits MUST NOT be introduced.

### Long-lived branches

| Branch | Purpose | Release role | Write policy | Merge |
| --- | --- | --- | --- | --- |
| `main` | Stable source of truth | releases | Only receives fast-forward promotions of `development` (`npm run promote`). | Fast-forward |
| `development` | Active development | pre-releases | Feature, fix, chore, and documentation PRs target this branch. | Squash |

### Branch naming

Use short-lived branches for regular work:

* `feat/<topic>`
* `fix/<topic>`
* `docs/<topic>`
* `chore/<topic>`
* `refactor/<topic>`

After a successful rebase between those branches, push with lease:

```bash
git push --force-with-lease
```

## Tests

Run the relevant [theme test commands](tests/README.md) for each change and register changed parameters or shortcodes in `tests/catalog.yaml`. `npm test` uses the Node test runner and feature mini-sites; browser, static, visual, and Lighthouse checks have separate commands. The coverage gate checks registration and test paths, not complete behavioural coverage.

Follow [the manual testing guide](tests/manual-tests.md) after relevant UI changes and for release candidates. Record the tested commit, environment, scope, and findings in the pull request or release record. Initial screenshot approval establishes a starting point; changed screenshots and relevant accessibility behaviour need fresh review.

## Pull request workflow

1. Fork the repository and create a focused branch.
2. Keep the change set small and cohesive (which means, DO NOT introduce multiple changes in a single PR).
3. Update docs for all user-facing changes.
4. Run quality checks locally:

```bash
npm run lint
```

 `npm run lint` runs Biome, lockfile-lint, markdownlint, the TypeScript check, and yamllint on the whole repository. The `Theme tests` workflow runs the same command in CI.

1. If your change affects behaviour, validate with Hugo locally (for example `hugo` or `hugo server` in the relevant project).
2. Open a pull request with:

* a clear summary,
* motivation/context,
* screenshots when UI/visual output changes,
* linked issues (for example: `Fixes #123`).

## Circumventing git hooks

To prevent `git commit` and `git push` from running hooks you can use the `--no-verify` flag:

```bash
git commit --no-verify -m "docs: update README"
git push --no-verify origin my-feature-branch
```

This should be used sparingly and only when you have a good reason to bypass checks. If you find yourself needing to use `--no-verify` frequently, please consider improving the hooks or contributing fixes to reduce false positives.

## Documentation contributions

The theme documentation lives in a separate repository at [gohugo-ananke/documentation](https://github.com/gohugo-ananke/documentation).

### Documentation obligations

Every pull request with a user-facing change needs a matching pull request in the documentation repository, or a short reason in the pull request template why no change is needed. The check "Require a documentation decision" fails on pull requests into `development` until the documentation item is checked and the line "Documentation PR or reason:" has a value. Dependabot pull requests are exempt. The documentation organises pages by reader need: tutorials, how-to guides, explanation, and reference. Change only the document types that the change affects:

* **New or changed option or shortcode:** update its row in the [configuration reference](https://gohugo-ananke.github.io/documentation/configuration/reference/) or its shortcode reference page. Give the type, default, scope (site, page, or both), the first release, and an example that you tested. Add or update the `docs` path of the entry in `tests/catalog.yaml`; the coverage gate requires it.
* **Changed task or workflow:** update the how-to guide that describes it.
* **Breaking change or deprecation:** add the change to [Update Ananke](https://gohugo-ananke.github.io/documentation/get-started/update-ananke/#changes-that-need-action) and link an upgrade guide.
* **New concept or trade-off:** add or update an explanation page only when readers need it to make a choice. A feature does not need one page of each type.

Mark a new feature with the `since` shortcode and its first release. Until that release is published, keep the documentation pull request unmerged, or mark the content as a preview. Do not describe unreleased behaviour as available.

Publish the documentation only after the stable theme release, in the [release and publication order](https://gohugo-ananke.github.io/documentation/help/development/#release-and-publication-order).

## Attribution

If you want to receive attribution for your contribution please follow the [contribution guidelines](https://allcontributors.org/en/bot/usage/) to add yourself to the list of contributors [in the Ananke theme documentation](https://github.com/gohugo-ananke/documentation/). A permanently open issue to add your contribution can be found [at the documentation repository](https://github.com/gohugo-ananke/documentation/issues/1). Read the initial message to understand how to add yourself to the list of contributors.

## License

By contributing, you agree that your contributions are provided under the repository license in [LICENSE.md](LICENSE.md).
