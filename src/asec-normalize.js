/** Normalize live ASEC `document.body.innerText` captures for parseAsec. */
export function normalizeAsecCaptureText(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Capture text required');
  let t = text.replace(/\r/g, '');
  // Collapse blank lines introduced by React text nodes.
  t = t.replace(/\n{2,}/g, '\n');
  // Join split "Label:\nvalue" forms used by the live DOM.
  t = t.replace(/^(Rank|Top Speed|Acceleration|Handling|Nitro|Stage|Cumulative|Uncommon Parts|Rare Parts|Epic Parts):\n([^\n]+)$/gim, '$1: $2');
  // Headings may appear as plain lines without markdown hashes.
  return t.trim() + '\n';
}

export function extractAsecMetaFromCapture(capture, overrides = {}) {
  const text = capture?.body_text || '';
  const title = String(capture?.title || '');
  const url = String(capture?.url || overrides.sourceUrl || '');
  const m = url.match(/^https:\/\/asec\.tools\/cars\/(\d+)\/?$/);
  if (!m) throw new Error('Capture URL must be https://asec.tools/cars/<id>');
  const nameFromTitle = title.replace(/^ASEC\s*-\s*/i, '').trim();
  const classMatch = text.match(/Class:\s*\n?\s*([DCBAS])/i);
  const starsMatch = text.match(/Max Stars:\s*\n?\s*(★+)/);
  return {
    carId: overrides.carId,
    name: overrides.name || nameFromTitle,
    carClass: overrides.carClass || classMatch?.[1],
    maxStars: overrides.maxStars || (starsMatch ? starsMatch[1].length : undefined),
    sourceUrl: url.replace(/\/$/, ''),
    speedUnit: overrides.speedUnit || 'km/h',
    orderConfirmed: overrides.orderConfirmed === true,
  };
}
