'use strict';
// npm run check: prints the register check for data/agents.json. Another file and date: npm run check -- my-agents.json 2027-03-01

const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const { checkRegister } = require('./check');
const { weeklySummary } = require('./message');

const file = process.argv[2] || path.join(__dirname, '..', 'data', 'agents.json');
const day = process.argv[3] || cfg.demoDate;
const today = day ? Date.parse(day) : Date.now();
if (Number.isNaN(today)) {
  console.error(`Not a date: ${day}. Use a date like 2027-03-01.`);
  process.exit(1);
}


let agents;
try {
  agents = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (err) {
  console.error(`Could not read ${file} as JSON: ${err.message}`);
  process.exit(1);
}

const result = checkRegister(agents, today, cfg);
const pad = (text, width) => String(text).padEnd(width);
console.log(`Register check for ${new Date(today).toISOString().slice(0, 10)}\n`);
console.log(pad('Agent', 17) + pad('Status', 10) + pad('Attention', 11) + pad('Controls', 10) + 'Next step');
for (const r of result.rows) console.log(pad(r.id, 17) + pad(r.status, 10) + pad(r.attention, 11) + pad(r.controls.length, 10) + r.action);
for (const r of result.rows.filter((row) => row.missing.length)) console.log(`\n${r.id} needs evidence for:\n${r.missing.map((name) => `  - ${name}`).join('\n')}`);
console.log(`\nMessage for Slack:\n\n${weeklySummary(result)}`);
