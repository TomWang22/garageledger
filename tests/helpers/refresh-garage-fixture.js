/**
 * Garage + catalog fixtures for refresh-candidate tests.
 *
 * The ordinary unit path reads only the committed files under tests/fixtures/.
 * It never lists private/, so audit exports such as a9-full-rank-garage-carids.json
 * cannot be picked up by name. A private export is used only when its path is given
 * explicitly through the environment and the file passes a schema check.
 */
import {existsSync, readFileSync} from 'node:fs';
import {isAbsolute, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {empty, ingest} from '../../src/model.js';

export const REFRESH_GARAGE_FIXTURE_ENV = 'GL_REFRESH_GARAGE_FIXTURE';
export const REFRESH_CATALOG_FIXTURE_ENV = 'GL_REFRESH_CATALOG_FIXTURE';

export const UNIT_GARAGE_FIXTURE = fileURLToPath(new URL('../fixtures/refresh-garage-backup.json', import.meta.url));
export const UNIT_CATALOG_FIXTURE = fileURLToPath(new URL('../fixtures/refresh-garage-catalog.json', import.meta.url));

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** 'garageledger-1' | 'a9garage_export' | null. Only these two shapes are ingestable. */
export function garageDocSchema(doc) {
  if (!isObject(doc) || !Array.isArray(doc.cars)) return null;
  if (doc.schema === 'garageledger-1') return 'garageledger-1';
  if (doc.a9garage_export === 1 || doc.local_schema === 2) return 'a9garage_export';
  return null;
}

/** Catalog rows keyed by car_id, or null when the document has no catalog rows. */
export function catalogFromDoc(doc) {
  const rows = Array.isArray(doc?.cars) ? doc.cars : (Array.isArray(doc?.catalog) ? doc.catalog : null);
  if (!rows || !rows.length || !rows.every((row) => isObject(row) && typeof row.car_id === 'string')) return null;
  return Object.fromEntries(rows.map((row) => [row.car_id, row]));
}

function readJson(path) {
  try {
    return {doc: JSON.parse(readFileSync(path, 'utf8')), error: null};
  } catch (error) {
    return {doc: null, error: error.message};
  }
}

function loadFixture(garagePath, catalogPath) {
  const garage = readJson(garagePath);
  const catalog = readJson(catalogPath);
  if (garage.error) return {skip: `${garagePath} is not readable JSON: ${garage.error}`};
  if (catalog.error) return {skip: `${catalogPath} is not readable JSON: ${catalog.error}`};
  const schema = garageDocSchema(garage.doc);
  if (!schema) {
    return {skip: `${garagePath} is not a garageledger-1 backup or a9garage_export garage export`};
  }
  const catalogById = catalogFromDoc(catalog.doc);
  if (!catalogById) return {skip: `${catalogPath} has no catalog rows with car_id`};
  const state = schema === 'garageledger-1' ? structuredClone(garage.doc) : ingest(empty(), garage.doc);
  return {garagePath, catalogPath, schema, state, catalog: catalogById};
}

/** Ordinary unit path: committed fixtures only. */
export function unitRefreshFixture() {
  const loaded = loadFixture(UNIT_GARAGE_FIXTURE, UNIT_CATALOG_FIXTURE);
  if (loaded.skip) throw new Error(`Committed refresh fixture is invalid: ${loaded.skip}`);
  return loaded;
}

/**
 * Optional private integration path. Both paths must be set explicitly; relative
 * paths resolve against `root` (the repo root by default). Returns {skip} with a
 * reason when a path is unset, missing, or fails the schema check.
 */
export function privateRefreshFixture({env = process.env, root = REPO_ROOT} = {}) {
  const garageSetting = env?.[REFRESH_GARAGE_FIXTURE_ENV];
  const catalogSetting = env?.[REFRESH_CATALOG_FIXTURE_ENV];
  if (!garageSetting) return {skip: `${REFRESH_GARAGE_FIXTURE_ENV} is not set; private garage export check skipped`};
  if (!catalogSetting) return {skip: `${REFRESH_CATALOG_FIXTURE_ENV} is not set; private garage export check skipped`};
  const garagePath = isAbsolute(garageSetting) ? garageSetting : resolve(root, garageSetting);
  const catalogPath = isAbsolute(catalogSetting) ? catalogSetting : resolve(root, catalogSetting);
  if (!existsSync(garagePath)) return {skip: `${REFRESH_GARAGE_FIXTURE_ENV} points at a missing file: ${garagePath}`};
  if (!existsSync(catalogPath)) return {skip: `${REFRESH_CATALOG_FIXTURE_ENV} points at a missing file: ${catalogPath}`};
  return loadFixture(garagePath, catalogPath);
}
