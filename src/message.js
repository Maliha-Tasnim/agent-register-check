'use strict';
// Plain-text messages for Slack: short, one agent per line, always with a name to talk to.

const { QUESTIONS, CONTROLS } = require('./rules');

const TITLES = { 'fix now': 'Live, with something missing', 'not ready': 'Not ready to go live', review: 'Review is late' };

function why(row) {
  if (row.action === 'review') return row.overdue === 'no review date' ? 'no usable review date' : `review ${row.overdue} days late`;
  return row.reasons.join('; ');
}

function weeklySummary(result) {
  if (!result.toFix) return `All ${result.total} agents have an owner, evidence and a recent review. Nothing to do this week.`;
  const lines = [`${result.toFix} of ${result.total} agents need something this week.`];
  for (const action of Object.keys(TITLES)) {
    const rows = result.rows.filter((r) => r.action === action);
    if (!rows.length) continue;
    lines.push('', `*${TITLES[action]}*`);
    for (const row of rows) lines.push(`- ${row.id} (${row.sendTo}): ${why(row)}`);
  }
  return lines.join('\n');
}

// A new request, drafted by AI. It lists what the AI could not tell, so a person asks instead of guessing.
function requestMessage(draft, checked) {
  const lines = [`New agent request: *${draft.job}*`, `Asked by ${draft.askedBy}`, ''];
  for (const [q, meta] of Object.entries(QUESTIONS)) lines.push(`- ${meta.ask} ${draft.answers[q] === 'ask' ? '*not clear, please ask*' : draft.answers[q]}`);
  if (checked.controls.length) lines.push('', 'Needed before go-live:', ...checked.controls.map((id) => `- ${CONTROLS[id].name}`));
  lines.push('', 'Drafted by AI. Nothing is in the register until a person checks the answers, names an owner and adds it.');
  return lines.join('\n');
}

module.exports = { weeklySummary, requestMessage };
