import fs from 'node:fs';
import {parseAsec} from '../src/reference-ingest.js';
import {normalizeAsecCaptureText, extractAsecMetaFromCapture} from '../src/asec-normalize.js';
import {resolveIdentity} from '../src/identity-map.js';

const [capturePath, outText, ...rest] = process.argv.slice(2);
if (!capturePath) throw Error('Usage: node tools/asec_from_capture.mjs capture.json [out.txt] [--parse]');
const capture = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
const text = normalizeAsecCaptureText(capture.body_text || '');
if (outText) fs.writeFileSync(outText, text);
const url = capture.url || '';
const asecId = Number(url.match(/\/cars\/(\d+)/)?.[1]);
const resolved = resolveIdentity({asecId, name: capture.title?.replace(/^ASEC\s*-\s*/i, '')});
const meta = extractAsecMetaFromCapture(capture, {
  carId: resolved.match?.canonicalId,
  name: resolved.match?.displayName,
  carClass: undefined,
  orderConfirmed: rest.includes('--parse'),
});
console.log(JSON.stringify({
  url,
  asecId,
  resolved: resolved.match?.canonicalId ?? null,
  textChars: text.length,
  metaPreview: {name: meta.name, carClass: meta.carClass, maxStars: meta.maxStars, speedUnit: meta.speedUnit},
}, null, 2));
if (rest.includes('--parse')) {
  if (!meta.carId || !meta.carClass || !meta.maxStars) throw Error('Cannot parse without resolved identity/class/stars');
  meta.orderConfirmed = true;
  const parsed = parseAsec(text, meta);
  console.log(JSON.stringify({
    car_id: parsed.car_id,
    profiles: Object.keys(parsed.star_profiles).length,
    costComplete: parsed.upgrade_costs_complete,
    issues: parsed.issues,
    stockRank: parsed.stock_stats.rank,
  }, null, 2));
}
