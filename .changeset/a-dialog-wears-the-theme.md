---
'@saasicat/ui-vue': patch
---

The dialogs and menus of the platform's pages wear the theme

A dialog, a menu or a list that a page of the administration opens wears the theme, in light and in
dark. The class the theme reaches them by, and one you name yourself in
`quasarOptions.config.globalNodes.class`, only arrived at what your own pages open.

Their text is set in the font of the page, `--sa-font-body`, those of your own pages included. It
used to be the font of your `<body>`.

Buttons and tabs show their label as it is written, in dialogs, on pages and in the header and the
drawer of `AdminLayout`. Yours do as well, without `no-caps`; where you want capitals, write them.

On the features page the state, the buttons and the badges of a row no longer lie on each other on a
phone or a tablet, and a long key or name breaks inside its row.
