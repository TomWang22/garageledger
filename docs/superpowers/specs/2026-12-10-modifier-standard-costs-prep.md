# Modifier vehicles — standard costs separable from EVO/OC (PR #26 prep)

**Status:** documentation only — no full EVO/OC reconstruction in PR #26.

## Cohort (13)

Acura 2017 NSX, BMW 3.0 CSL Hommage, Bugatti Chiron, Chevrolet Camaro LT, Chevrolet Corvette ZR1, Ferrari Enzo, Ferrari SF90 Stradale, Ford Shelby GT350R, Italdesign Zerouno, Lamborghini Centenario, Lamborghini Murciélago LP 640 Roadster, McLaren P1, Porsche 911 Carrera RS 3.8.

## What can be managed independently

| Concern | Separable now? |
|---------|----------------|
| Standard stage / common / rare / epic **installed counts** | Yes — via Parts editor / future manual assist |
| Standard upgrade **credit remaining-cost** (complete schedule) | Yes — when installed standard counts are known |
| Tracker / calculated **performance** with modifiers | No — modifier effects unknown |
| Full EVO/OC reconstruction | Out of scope |

Ordinary installed stages, parts, and standard costs can be tracked without solving unknown modifier effects. Do not invent EVO/OC performance or cost models in this PR.
