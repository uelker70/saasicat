---
'@saasicat/spec': patch
'@saasicat/ui-vue': patch
---

The line under the name says "Administration"

Where your application names nothing of its own, the sign-in page and the menu say "Administration"
under its name, in the language of the page. They said "SuperAdmin" in every language.

**Do this:** where your `config/saas.yaml` says `label: SuperAdmin`, delete the line. It was the
example in the schema, and it stands before the new word on the sign-in page. A label of your own
stays. See 'The sign-in page says "Administration" under the name' in `docs/guides/upgrade-to-1.0.md`.
