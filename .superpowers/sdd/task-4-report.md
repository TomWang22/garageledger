# Task 4 report — Layout sticky offset and workspace width

## Status

DONE

Added sticky-nav scroll offsets (72 px desktop/tablet, 120 px mobile), explicit route-top
restoration, and manual browser history restoration for nav/back/forward. Functional
Collection, Compare, Investment, and Analytics roots now fill the `app-main` content box;
authenticated Home remains centered at `max-width:1120px`.

Compact Collection artwork now uses an overridable 12:5 frame while all other artwork
retains 16:9. Existing 2 px gold `:focus-visible` outlines and their 2 px offset remain.

## Files

- Updated `src/style.css`
- Updated `src/AppShell.jsx`
- Updated `src/use-app-route.js`
- Updated `src/VehicleArtwork.jsx`
- Added `tests/layout-shell.test.js`

## TDD and automated verification

RED runs covered missing sticky offsets/workspace widths/route reset, the inline artwork
ratio overriding compact CSS, native back-scroll restoration, and the mobile header offset.

```text
node --test --test-concurrency=1 'tests/*.test.js'
535 passed, 0 failed

npm run build
passed (existing >500 kB chunk advisory only)
```

## Browser verification

Used a local 12-car fixture without API writes and checked:

- Desktop 1280×900: Home is centered at 1120 px; functional content is 1203 px, exactly
  the available padded main width. Compact Collection shows 6 columns and 73 px artwork.
- Tablet 768×1024: 3 compact columns, 91 px artwork, no horizontal overflow.
- Mobile 390×844: 1 readable column, 142 px artwork (down from the 16:9 191 px budget),
  no horizontal overflow; closed sticky header measured 110 px against the 120 px offset.
- At rest, headings sit below the sticky nav. At `scrollY=536`, nav stayed at top 0.
  Nav to Compare, browser Back, and browser Forward each returned to `scrollY=0`;
  heading top was 95 px with nav bottom at 65 px on desktop.
- Keyboard focus measured as a solid 2 px gold outline with 2 px offset.

Screenshots reviewed: desktop Home, desktop compact Collection, tablet compact Collection,
and mobile compact Collection. Remaining issue: the Vite bundle-size advisory is unchanged
and outside this layout task.
