---
'@saasicat/nest': patch
---

An add-on that ends inside a month is charged its days of that month

The last period of an add-on that ends between two of the plan's billing days,
because its minimum term or its plan ends there, was charged as a share of the
wrong month. At 10 a month, billed on the 16th, an add-on ending on 10 December
was charged the whole 10 for 24 of 30 days, and one ending on 26 November 2.44
for 10 of 30. Both are now charged by their days of the month they lie in, 8.00
and 3.33 (`SC-PRIC-002`), and a reduction for a withdrawn feature is taken by
the same share. A period that ends on the plan's billing day, the short first
one included, costs what it did.

There is nothing to change. A period an account has charged already stays as it
is.
