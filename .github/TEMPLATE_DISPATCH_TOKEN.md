# Renew the template dispatch token

The workflow `.github/workflows/template-update-dispatch.yml` starts the "Update Ananke release" and "Hugo latest build watch" workflows in `gohugo-ananke/template-hugo-mod` and `gohugo-ananke/template-git-submod` after each stable release. It uses the repository secret `ANANKE_TEMPLATE_DISPATCH_TOKEN`, because the built-in `GITHUB_TOKEN` cannot start workflows in other repositories.

The secret holds a fine-grained personal access token. The organisation limits these tokens to 366 days, so you must replace the token every year.

| Item | Current value |
| --- | --- |
| Token name | `ananke-template-dispatch` |
| Owner | Patrick Kollitsch (organisation owner) |
| Created | 2026-12-18 |
| Expires | 2027-12-19 |
| Reminder | Google Calendar, 2027-12-01 |

Update this table each time you renew the token.

## What happens when the token expires

The dispatch job fails with an authentication error at the next stable release, and GitHub notifies the person who published the release. Nothing breaks permanently: the daily schedule in both template repositories still updates them, but up to a day later. But GitHub disables that schedule after 60 days without activity in a template repository. The dispatch workflow enables it again, but only when it runs with a valid token.

## Before you start

* You need owner rights in the `gohugo-ananke` organisation.
* The organisation must allow fine-grained personal access tokens. Check this in the organisation settings under **Third-party Access** > **Personal access tokens** > **Settings**.
* The organisation requires administrator approval for these tokens. A token that an organisation owner creates is active at once and needs no approval. A token from another person appears under **Pending requests** and an owner must approve it.
* Do not renew the token between a promotion to `main` and the release that follows. The test run in step 3 updates the templates, and `template-git-submod` follows the `main` branch of Ananke. In that window, it would take unreleased commits.

## Steps

1. Create the new token on the [new fine-grained token page](https://github.com/settings/personal-access-tokens/new):

   | Field | Value |
   | --- | --- |
   | Token name | `ananke-template-dispatch` (add the year if the old token still exists) |
   | Resource owner | `gohugo-ananke` |
   | Expiration | the longest value that the form allows (366 days) |
   | Repository access | **Only select repositories**: `template-hugo-mod` and `template-git-submod` |
   | Repository permissions | **Actions: Read and write**. GitHub adds **Metadata: Read-only** automatically. Leave all other permissions at **No access**. |

   GitHub shows the token only once. Do not close the page before you finish step 2.

2. Replace the secret. Run this command in your own terminal. It asks for the value, so the token does not go into your shell history:

   ```bash
   gh secret set ANANKE_TEMPLATE_DISPATCH_TOKEN --repo gohugo-ananke/ananke
   ```

   You can also use the [Actions secrets page of the repository](https://github.com/gohugo-ananke/ananke/settings/secrets/actions).

3. Test the new token. Start the dispatch workflow by hand. It uses the latest stable release:

   ```bash
   gh workflow run template-update-dispatch.yml --repo gohugo-ananke/ananke --ref main
   ```

   Then check the results:

   ```bash
   gh run list --repo gohugo-ananke/ananke --workflow template-update-dispatch.yml --limit 1
   gh run list --repo gohugo-ananke/template-hugo-mod --event workflow_dispatch --limit 2
   gh run list --repo gohugo-ananke/template-git-submod --event workflow_dispatch --limit 2
   ```

   Expected result: the dispatch run passes, and each template repository has a new `workflow_dispatch` run of "Update Ananke release" and one of "Hugo latest build watch", and both pass. If the templates already use the latest release, the update runs commit nothing.

4. Delete the old token on the [fine-grained token page](https://github.com/settings/personal-access-tokens).

5. Update the table at the top of this file, and create a reminder about two weeks before the new expiry date.

## Troubleshooting

| Problem | Cause and fix |
| --- | --- |
| `Missing secret ANANKE_TEMPLATE_DISPATCH_TOKEN` | The secret is empty or has a different name. Do step 2 again. |
| `HTTP 401` or `Bad credentials` | The token has expired or was deleted. Create a new token. |
| `HTTP 403` or `Resource not accessible by personal access token` | The token does not have **Actions: Read and write**, does not include both template repositories, or its resource owner is not `gohugo-ananke`. Edit the token or create a new one. |
| `HTTP 404` for `ananke-release-update.yaml` or `hugo-release-check.yaml` | The workflow in a template repository has a different file name now. Update `TEMPLATE_WORKFLOWS` in the dispatch workflow. |
| The token stays pending | A person who is not an organisation owner created it. An owner must approve it under **Pending requests**. |
| `proxy.golang.org does not list ...` | Not a token problem. The Go module proxy was slow. The daily schedule in `template-hugo-mod` updates it later, or you start the dispatch workflow again. |
