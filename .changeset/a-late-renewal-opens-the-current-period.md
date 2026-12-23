---
'@saasicat/nest': patch
---

A renewal that runs late charges every period

Where an application's renewal job had not run for longer than a billing period,
`computeNextPeriod` and `computeNextBundlePeriod` answered with one window over
all the months missed, and the account charged that window once: a plan at 49
with an add-on at 10, paid from 16 November and renewed on 20 February, was
charged 118 instead of 236. Both now answer with the period that runs at the
moment of the renewal, and the account charges each period before it on its own,
at the price that applied when it began (`SC-PRIC-054`). The subscription shows
the running month, and a plan change is measured on it.

For integrators:

- A job that writes what the two functions answer changes nothing. After a gap,
  `currentPeriodStart` is the last boundary before the run and no longer the end
  of the window before; a job that ran on time writes what it wrote.
- A window over several months that an earlier version already wrote and charged
  stays as it is. The next renewal goes on from its end.
- On a row without `billingAnchorDay`, `resolvePlanCalendar` reads the later of
  the days the window begins and ends on, so that a window begun on the last day
  of February keeps the 31st. Pass `currentPeriodEnd` beside
  `currentPeriodStart`; without it the day the window began counts, as before.
