# Extended performance coverage results (PR #97)

Unlocked personal cars: **276**. PG 5556, workspace revision 77. Counts are cars.

| Metric | Before calc | After calc | After+Prefer A9Garage |
| --- | ---: | ---: | ---: |
| Ground top speed | 271 | 271 | 271 |
| Maximum air speed | 14 | 14 | **15** |
| Corrected real air (ref-only) | 14 | 14 | **15** |
| Nitro Normal | 0 (14 ref-only) | **14** | **15** |
| Nitro Triple-tap | 0 (14 ref-only) | **14** | **15** |
| Nitro Perfect | 0 (14 ref-only) | **14** | **15** |
| Nitro Shockwave | 0 (14 ref-only) | **14** | **15** |
| Nitro speed gain | 0 | **14** | **15** |
| Ground acceleration | 0 (audit key bug) | **267** | **267** |
| Air acceleration | 0 | 0 | 0 |

Recovered: 14 EVO A9Garage Lab nitro calculated; 1 Standard gold-max (Lykan) under Prefer A9Garage; ground-accel audit key fix. EVO catalog covers **17/276** unlocked cars — remaining air/nitro needs Correct values… (no silent A9↔ASEC fill).
