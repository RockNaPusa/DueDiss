// Loads Chani's roast lines from ml/DueDiss_Roast_Collection.csv into MongoDB.
// Columns: Mild,Medium,Savage  (one roast per cell)
const fs = require('fs');
const path = require('path');
const Roast = require('../models/Roast');

const CSV_PATH = path.join(__dirname, '..', '..', 'ml', 'DueDiss_Roast_Collection.csv');

const FALLBACK = [
  { level: 'Mild', text: 'That task is not going to finish itself. Believe me, I checked.' },
  { level: 'Medium', text: 'Overdue again? Your deadline left without you.' },
  { level: 'Savage', text: 'This task has been overdue so long it qualifies for a pension.' },
];

// Small CSV reader that understands "quoted, cells"
const parseCsv = (text) => {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
};

const loadRoastsFromCsv = () => {
  try {
    const rows = parseCsv(fs.readFileSync(CSV_PATH, 'utf8').replace(/^﻿/, ''));
    const header = rows.shift().map((h) => h.trim());
    const roasts = [];
    for (const r of rows) {
      header.forEach((level, i) => {
        const text = (r[i] || '').trim();
        if (text && ['Mild', 'Medium', 'Savage'].includes(level)) roasts.push({ level, text });
      });
    }
    return roasts.length ? roasts : FALLBACK;
  } catch (err) {
    console.warn('Could not read roast CSV, using fallback roasts:', err.message);
    return FALLBACK;
  }
};

// force = true wipes and reloads; otherwise only fills an empty collection
const seedRoasts = async (force = false) => {
  if (!force && (await Roast.estimatedDocumentCount()) > 0) return 0;
  const roasts = loadRoastsFromCsv();
  await Roast.deleteMany({});
  await Roast.insertMany(roasts);
  return roasts.length;
};

module.exports = { seedRoasts, loadRoastsFromCsv };
