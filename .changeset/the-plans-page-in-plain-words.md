---
'@saasicat/core': patch
'@saasicat/nest': patch
'@saasicat/ui-vue': patch
---

The plans page says what happens in plain words, and publishes the version it shows

The texts of the plans page, its editor, its review and its dialogs are worded
for the person who sells, in English and in German. Several said what the
platform does not do. Renaming a plan is said to apply at once, not in a draft.
No tenant is moved to a new version, it is offered to them. The last day of sale
is the day that is still sold, and it may be today.

**Publishing from the page of a plan shows what is stored.** The dialog reads the
draft again, names its days, its prices and its change note, and says so where
somebody else has published or discarded it meanwhile. Every way to publish a
plan version from the administration asks for the change note. A version that is
published and not on sale yet is saved, not published a second time, and is
compared with the version before it instead of with itself. Where somebody else
published a version while yours was in the review, yours is saved as a draft
under its new number, and published once you have confirmed it beside theirs.
Opening another plan before the first one was read no longer shows, or
publishes, the versions of the first.

**Behaviour change:** a version that is published and not on sale yet keeps its
place behind the version before it. Publishing it gave that one its last day, and
moving the first day afterwards left days on which the plan could not be bought.
Moved to today or to a day gone by, the version went on sale without anybody
confirming it. The server refuses both, with
`422 PLAN_VERSION_VALID_FROM_NOT_GAPLESS` and the new
`422 PLAN_VERSION_VALID_FROM_NOT_FUTURE`, as it did for add-ons, and the editor
says so at the field. A plan version whose days are sent as they stand is saved,
whatever they are. Look at the plans whose next version you moved since you
published it.

**Versions that cannot be read are not called none.** The page says why, offers
to read them again, and until then offers neither a new version nor to delete
the plan. The list and the matrix call them unknown. The pricing page and the
page of the add-ons say it as well; an add-on that could not be read does not
open.

The two prices of a plan version are typed in the language of the interface:
19,90, 1.234,56 or 1,234.56. An amount that cannot be read is said at its field
and keeps the editor open.

Every refusal of the server is said in the language of the interface, where you
are looking: at the name of a plan, in the dialog that creates one, in the review
and in every other dialog, and aloud where you have left that place meanwhile. A
session that has ended, a second factor that is not set up and a missing
permission are three different sentences. Where a `401` does not name what it
refused, the dialog that asks for the code says that the session may have ended.

The page of a plan counts the tenants on the plan, also when nothing is on sale.
Its audit log shows what happened to its versions; it was always empty. A
version with a successor no longer offers to end its sale, which the server
refuses. A deleted plan leaves the screen. On a phone the versions stand below
each other, and nothing covers anything else.

`useBulkPublish` takes `draftEndpoints`, the address of each draft. The change
note is stored there before the draft is published. Without it the note is lost,
because the publish route reads none. A failed item carries the sentence of the
refusal, without `HTTP 409:` in front of it. A second `run` sends only what is
not published yet; it used to send everything again and turn a published version
into a failed one.

For a client of the API: the codes are unchanged, the English `message` of
refusals about plans, add-ons and their versions is worded anew, and the numbers
in one stand in `params`. `params.operation` is gone from
`PLAN_HAS_PUBLISHED_VERSIONS`, the refusal to delete a plan, and
`PLAN_TERMINATE_BEFORE_RETIREMENT_MOVES` says in `dayParams` that its `date` is
a day. The upgrade guide lists the messages of the administration that moved.
