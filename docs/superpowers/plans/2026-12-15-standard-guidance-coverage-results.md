# Standard guidance + coverage results (follow-up to #97)

Unlocked: **276**. tw5126 revision **77** (read-only audit).

## Provider-guidance matrix (enabled suggestion chips; independent of EVO eligibility)

| Metric | ASEC enabled | A9Garage enabled | Neither |
| --- | ---: | ---: | ---: |
| Ground top speed | 219 | 219 | 57 |
| Ground acceleration | 219 | 219 | 57 |
| Handling | 219 | 219 | 57 |
| Nitro (basic) | 219 | 219 | 57 |
| Rank | 219 | 219 | 57 |
| Max air / nitro modes | 14–16 | 14–16 | 260–262 |
| Air acceleration | 0 | 0 | 276 |

219 = stock (68) + gold-max (137) Standard packages with catalogViews stats.  
57 = partial Standard packages (stock/gold-max chips withheld as current-config guidance).  
14 EVO-active; extended air/nitro still require retained EVO reference leaves (17 catalog rows).

## Snapshot availability (pref null)

Primary ground/accel/handling/nitro/rank remain largely calculated from configured Standard resolution.  
Air/nitro-mode speeds stay unavailable for non-EVO cars — **not present in retained Standard ASEC/A9 catalogs**.

## Missing dataset (authorization required for bulk recovery)

Full-garage Standard provider leaves for non-EVO vehicles: `topSpeed.air`, nitro-mode absolutes, `correctedRealAir`, steering/weight where unpublished.  
Do not invent; Correct values remains the override path until those leaves are authorized for acquisition.
