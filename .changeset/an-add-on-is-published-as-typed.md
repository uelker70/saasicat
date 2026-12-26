---
'@saasicat/ui-vue': patch
---

An add-on is published at the price that is typed, and a refused entry stays in its form

**Publishing an add-on could put the wrong price on sale.** The button published
what was stored last. An operator who typed a new price and pressed "Publish
version" without saving first published the old one, and a published version
cannot be changed. The form is now stored first, and where that fails nothing is
published. Look at the add-on versions you published from the administration:
their prices are what new bookings pay.

The dialog names the prices, the days, the offer and the last day the version
before is sold, and shows what changed in features, quotas and prices, and which
plans it can be booked with. A first version shows what it gives. With nothing
typed the draft is read again first, so the dialog shows what somebody else
stored meanwhile, or says that the draft was published or discarded.

A version that costs more or takes something away could not be published from the
administration at all, because the switch that confirms it was missing from the
dialog. It is there.

Amounts are typed and shown in the language of the interface, 12.345,67 or
12,345.67, and are readable in full at every width. An entry that cannot be used
is said at its field when you leave it, and saving or publishing brings you to
the first one. A version needs a change note to be published. Creating an add-on
says what is missing instead of offering a disabled button. Where only the first
version was refused, a second attempt no longer tries to create the add-on
again, and closing the form shows the add-on that exists. "Discard" stands only
at a draft, since the server refuses it for a scheduled version.

ENTER confirms the six digits of the second factor.

The fields of the pricing page keep the focus while you type. Each is stored
when you leave it, or with ENTER, and only if it changed. Two fields filled in
quickly no longer create two entries. Switching the plan, the version or the
language stores what is typed where it was typed: top features left open while
switching were written to the other version. A refused entry, a top feature as
well, stays in its field with the reason beside it, and is said once more when
you go on to another plan or leave the page.

In the dark theme the calendar button of a date field can be seen. The token
`--sa-touch-target` holds the least size a finger hits a control at.
