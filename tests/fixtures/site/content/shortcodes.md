---
title: Shortcode fixtures
since: 2.17.0
---

## Contact

{{< form-contact action="/contact-submit/" >}}

## Versions

{{< since "2.18.0" >}}
{{< since version="2.19.0" >}}
{{< since >}}

## Page index

{{< page-index >}}

## Edit links

{{< edit-page >}}
{{< edit-page "development" >}}
{{< edit-page branch="test-branch" >}}

## Callouts

{{< callout >}}Default **note** with [Hugo documentation](https://gohugo.io/).{{< /callout >}}

{{< callout "tip" >}}
Positional tip.
{{< /callout >}}

{{< callout type="important" >}}
Read this list:

* First item
* Second item

{{< /callout >}}

{{< callout "warning" "Before you start" >}}
First paragraph.

Second paragraph with `code`.
{{< /callout >}}

{{< callout type="danger" title="Data loss" >}}
Named danger.
{{< /callout >}}

## Alerts

> [!CAUTION] Alert title
> GitHub alert with `code`.

Text between the alerts.

> [!INFO]
> Alert with another type.

Text before the quote.

> Normal quote.
