import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { validateActivityExport } from './prepare-lab-ltg-activities.mjs';

export function unpackActivityExport(input) {
  const raw = input.replace(/^\ufeff/, '');
  if (raw.trimStart().startsWith('[')) {
    return JSON.parse(raw).map(row => {
      if (Object.keys(row).length !== 1 || typeof row.row_json !== 'string') throw Error('LTG_DASHBOARD_EXPORT_SHAPE_INVALID');
      return row.row_json;
    }).join('\n');
  }

  const [header, ...records] = raw.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  if (header !== 'row_json' && header !== '"row_json"') return raw;
  return records.map(record => {
    if (!/^"(?:[^"]|"")*"$/.test(record)) throw Error('LTG_DASHBOARD_CSV_INVALID');
    return record.slice(1, -1).replace(/""/g, '"');
  }).join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [rawFile, destination] = process.argv.slice(2);
  try {
    if (!rawFile || !destination) throw Error('LTG_EXPORT_INPUT_REQUIRED');
    const lines = validateActivityExport(unpackActivityExport(readFileSync(rawFile, 'utf8')));
    const methods = Object.create(null);
    for (const row of lines) {
      const { extraction_method: method } = JSON.parse(row);
      methods[method] = (methods[method] || 0) + 1;
    }
    const bytes = Buffer.from(lines.join('\n'), 'utf8');
    writeFileSync(destination, bytes, { flag: 'wx' });
    console.log(JSON.stringify({ status: 'LTG_SOURCE_VERIFIED', rows: lines.length, bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'), methods }));
  } catch (error) {
    console.error(/^[A-Z_]+$/.test(error.message) ? error.message : 'LTG_EXPORT_INVALID_OR_DESTINATION_EXISTS');
    process.exitCode = 1;
  }
}
