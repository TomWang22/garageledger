#!/usr/bin/env node
/**
 * Private screenshot extraction benchmark.
 * Usage: node tools/screenshot_benchmark.mjs private/screenshots [--out private/screenshot-benchmark.json]
 * Does not commit images. Writes aggregate metrics only.
 */
import fs from 'node:fs';
import path from 'node:path';
import {extractFromScreenshot} from '../src/screenshot-extract.js';
import {createOcrAdapter} from '../src/ocr-adapter.js';

const args = process.argv.slice(2);
const dir = args[0];
const outIdx = args.indexOf('--out');
const out = outIdx >= 0 ? args[outIdx + 1] : null;
if (!dir) throw new Error('Usage: node tools/screenshot_benchmark.mjs <dir> [--out report.json]');

const files = fs.readdirSync(dir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
const adapter = createOcrAdapter();
const rows = [];

for (const f of files) {
  const full = path.join(dir, f);
  const buf = fs.readFileSync(full);
  const category = /a9garage|compare|card/i.test(f) ? 'a9garage_vehicle_card' : 'in_game_vehicle_detail';
  const t0 = Date.now();
  const result = await extractFromScreenshot({
    image: buf,
    fileMeta: {name: f, type: 'image/png', size: buf.length},
    category,
    speedUnit: 'mph',
    adapter,
  });
  rows.push({
    file: f,
    category,
    ok: result.ok,
    layout: result.layout || result.intake.extraction.layout || null,
    vehicles: result.intake.vehicles.length,
    elapsed_ms: Date.now() - t0,
    ocr_confidence: result.intake.extraction.confidence,
    uploaded: result.intake.extraction.uploaded === true,
    identities: result.intake.vehicles.map((v) => v.displayName),
    ranks: result.intake.vehicles.map((v) => v.rank),
    ambiguous_fields: result.intake.vehicles.map((v) => (v.ambiguities || []).length),
    error: result.error || null,
  });
}

const report = {
  generated_at: new Date().toISOString(),
  engine: 'tesseract.js',
  uploads_images: false,
  image_count: rows.length,
  vehicles_detected: rows.reduce((n, r) => n + r.vehicles, 0),
  successful_extractions: rows.filter((r) => r.ok).length,
  mean_elapsed_ms: rows.length ? Math.round(rows.reduce((s, r) => s + r.elapsed_ms, 0) / rows.length) : null,
  note: 'Private images only. Identity/star accuracy requires human labels — this report lists detections, not claimed general OCR reliability.',
  rows,
};

const text = JSON.stringify(report, null, 2);
if (out) fs.writeFileSync(out, text);
console.log(text);
