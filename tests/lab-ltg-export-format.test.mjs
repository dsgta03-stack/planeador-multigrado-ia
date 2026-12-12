import assert from 'node:assert/strict';
import test from 'node:test';
import { unpackActivityExport } from '../scripts/curricular/verify-ltg-export.mjs';

const rows = [
  '{"id": 1, "title": "Un café, un \\"tema\\"", "activity_summary": "a\\nb"}',
  '{"id": 2, "title": "Ejemplo"}',
];
const ndjson = rows.join('\n');
const quoted = rows.map(row => '"' + row.replaceAll('"', '""') + '"');

test('LTG reads Studio CSV including CRLF, BOM, embedded quotes and punctuation', () => {
  assert.equal(unpackActivityExport('\ufeff"row_json"\r\n' + quoted.join('\r\n') + '\r\n'), ndjson);
});

test('LTG accepts Studio JSON strings and original NDJSON without reserializing rows', () => {
  assert.equal(unpackActivityExport(JSON.stringify(rows.map(row_json => ({ row_json })))), ndjson);
  assert.equal(unpackActivityExport(ndjson), ndjson);
});

test('LTG refuses extra result columns or malformed CSV', () => {
  assert.throws(() => unpackActivityExport('[{"row_json":"{}", "extra":1}]'), /LTG_DASHBOARD_EXPORT_SHAPE_INVALID/);
  assert.throws(() => unpackActivityExport('row_json\n"bad",extra'), /LTG_DASHBOARD_CSV_INVALID/);
});
