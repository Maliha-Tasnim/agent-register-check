'use strict';
// Settings a team would agree on before the first run.

module.exports = {
  // The made-up records are dated around this day. Set it to null to use today's date.
  demoDate: '2027-01-11',

  // How often a person looks at an agent again, in days, by how much attention it needs.
  reviewEvery: { high: 90, medium: 180, low: 365 },

  // A test counts when the agent was tried on at least this many past cases.
  minTestCases: 20,

  // Where the weekly summary and new requests go, and who gets agents without an owner.
  slackChannel: '#ai-governance',
  governanceLead: 'AI governance lead',

  // The AI step only fills in a short form, so a small, cheap model is enough.
  ai: { model: 'claude-haiku-5-5', effort: 'low', maxTokens: 512 },
};
