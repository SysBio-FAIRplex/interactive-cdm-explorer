/**
 * tsvParser.js — minimal RFC 4180-style TSV parser that handles:
 *   - Header row used as object keys.
 *   - Quoted fields wrapped in ".
 *   - "" inside a quoted field as an escaped quote.
 *   - Embedded \n / \r inside quoted fields (multi-line cells).
 *   - Tab as the field delimiter.
 *
 * The sysbio data dictionary uses quoted multi-line cells, so we cannot
 * just split('\n').split('\t').
 *
 * @param {string} text
 * @returns {{ headers: string[], rows: Array<Object<string, string>> }}
 */
export function parseTSV(text) {
  if (!text) return { headers: [], rows: [] };

  const rows = [];
  let field = '';
  let row = [];
  let inQuotes = false;
  const len = text.length;

  for (let i = 0; i < len; i++) {
    const c = text[i];

    if (inQuotes) {
      if (c === '"') {
        if (i + 1 < len && text[i + 1] === '"') {
          field += '"';
          i++; // skip the escaped quote
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }

    if (c === '"') {
      inQuotes = true;
      continue;
    }
    if (c === '\t') {
      row.push(field);
      field = '';
      continue;
    }
    if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      continue;
    }
    if (c === '\r') {
      // Handle \r\n (Windows) and bare \r — treated like \n boundary.
      if (i + 1 < len && text[i + 1] === '\n') i++; // skip the \n in \r\n
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      continue;
    }
    field += c;
  }
  // Flush trailing field/row.
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  if (rows.length === 0) return { headers: [], rows: [] };
  const headers = rows[0];
  const dataRows = rows.slice(1).filter((r) => r.some((cell) => cell !== '')).map((r) => {
    const obj = {};
    for (let i = 0; i < headers.length; i++) obj[headers[i]] = r[i] ?? '';
    return obj;
  });
  return { headers, rows: dataRows };
}
