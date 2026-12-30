'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const cfg = require('../src/config');
const agents = require('../data/agents.json');
const { QUESTIONS, CONTROLS, RULES } = require('../src/rules');
const { openQuestions, neededControls, attention, goLive, daysOverdue, checkAgent, checkRegister } = require('../src/check');
const { weeklySummary } = require('../src/message');

const TODAY = Date.parse('2027-01-11');
const plain = { exposure: 'staff', personalData: 'no', aboutPeople: 'no', acts: 'read', publishes: 'no' };
const agent = (answers = {}, more = {}) => ({ id: 'a', job: 'Test', owner: 'Ann', status: 'live', answers: { ...plain, ...answers }, evidence: {}, tested: { what: 'whole agent', pastCases: 30 }, lastReview: '2027-01-04', ...more });
const ids = (a) => neededControls(a).map((c) => c.id);

test('every rule points to a real question, real answers and real controls', () => {
  for (const rule of RULES) {
    assert.ok(QUESTIONS[rule.question], rule.id);
    for (const answer of rule.is) assert.ok(QUESTIONS[rule.question].answers.includes(answer), `${rule.id}: ${answer}`);
    for (const id of rule.needs) assert.ok(CONTROLS[id], `${rule.id}: ${id}`);
  }
});

test('every control is used by a rule and names its evidence and source', () => {
  const used = new Set(RULES.flatMap((r) => r.needs));
  for (const [id, control] of Object.entries(CONTROLS)) {
    assert.ok(used.has(id), id);
    assert.ok(control.evidence && control.source, id);
  }
});

test('an agent that only reads, for staff only, needs no extra controls', () => assert.deepEqual(ids(agent()), []));
test('personal data adds masking and a data protection check', () => assert.deepEqual(ids(agent({ personalData: 'yes' })), ['data-removed', 'data-check']));
test('customers must be told they are talking to AI', () => assert.deepEqual(ids(agent({ exposure: 'customers' })), ['say-its-ai']));
test('helping decide about people needs a person twice: for the class and for the decision', () => assert.deepEqual(ids(agent({ aboutPeople: 'supports' })), ['person-classifies', 'person-decides']));
test('an agent that changes things needs limits, a log and an off switch', () => assert.deepEqual(ids(agent({ acts: 'change' })), ['limited-access', 'action-log', 'stop-switch']));
test('published content is checked', () => assert.deepEqual(ids(agent({ publishes: 'yes' })), ['content-check']));

test('attention: people first, then what it can change or who sees it', () => {
  assert.equal(attention(agent({ aboutPeople: 'decides' })), 'high');
  assert.equal(attention(agent({ personalData: 'sensitive' })), 'high');
  assert.equal(attention(agent({ acts: 'change' })), 'medium');
  assert.equal(attention(agent({ exposure: 'public' })), 'medium');
  assert.equal(attention(agent({ personalData: 'yes' })), 'low');
});

test('go-live: ready when it has an owner, answers, evidence and a test', () => assert.deepEqual(goLive(agent(), cfg), { ready: true, reasons: [], missing: [] }));
test('go-live: no owner blocks it, and spaces are not an owner', () => assert.deepEqual(goLive(agent({}, { owner: '  ' }), cfg).reasons, ['no owner']));
test('go-live: an open or unknown answer blocks it instead of passing silently', () => {
  assert.deepEqual(openQuestions(agent({ acts: 'ask', publishes: 'maybe' })), ['acts', 'publishes']);
  assert.equal(goLive(agent({ acts: 'ask' }), cfg).ready, false);
  assert.equal(goLive({ ...agent(), answers: undefined }, cfg).ready, false);
});
test('go-live: missing evidence is named when it is one, counted when there are more', () => {
  assert.deepEqual(goLive(agent({ exposure: 'public' }), cfg).reasons, ['no evidence for "People are told they are talking to AI"']);
  assert.deepEqual(goLive(agent({ acts: 'change' }), cfg).reasons, ['no evidence for 3 controls']);
});
test('go-live: too few past cases is not a test', () => {
  assert.deepEqual(goLive(agent({}, { tested: { pastCases: 5 } }), cfg).reasons, ['tested on only 5 past cases']);
  assert.deepEqual(goLive(agent({}, { tested: null }), cfg).reasons, ['not tested on past cases']);
});
test('go-live: testing the model is not testing the agent', () => {
  assert.deepEqual(goLive(agent({}, { tested: { what: 'model only', pastCases: 50 } }), cfg).reasons, ['only the model was tested, not the whole agent']);
  assert.equal(goLive(agent({}, { tested: { pastCases: 50 } }), cfg).ready, false);
});

test('reviews: due by attention level, and only for live agents', () => {
  const late = { lastReview: '2026-07-01' };
  assert.equal(daysOverdue(agent({ acts: 'change' }, late), TODAY, cfg), 14);
  assert.equal(daysOverdue(agent({}, late), TODAY, cfg), 0);
  assert.equal(daysOverdue(agent({ acts: 'change' }, { ...late, status: 'trial' }), TODAY, cfg), 0);
});
test('reviews: no date, a typo or a day in the future never counts as reviewed', () => {
  for (const lastReview of ['', undefined, 'last spring', '2072-01-04']) {
    const row = checkAgent(agent({}, { lastReview }), TODAY, cfg);
    assert.equal(row.overdue, 'no review date', String(lastReview));
    assert.equal(row.action, 'review');
  }
});

test('a status that is not on the list is checked like a live agent', () => {
  for (const status of ['Live', 'in use', '', undefined]) assert.equal(checkAgent(agent({}, { status }), TODAY, cfg).action, 'fix now', String(status));
});
test('retired agents are left out', () => assert.equal(checkRegister([agent(), agent({}, { id: 'old', status: 'retired', owner: '' })], TODAY, cfg).total, 1));
test('two records with one id are both flagged', () => {
  const { rows } = checkRegister([agent(), agent({}, { owner: 'Bob' })], TODAY, cfg);
  for (const row of rows) assert.deepEqual([row.action, row.reasons], ['fix now', ['another record has the same id']]);
});

test('an agent without an owner goes to the governance lead', () => assert.equal(checkAgent(agent({}, { owner: '' }), TODAY, cfg).sendTo, cfg.governanceLead));

test('the made-up register gives the result in the README', () => {
  const result = checkRegister(agents, TODAY, cfg);
  assert.deepEqual(result.rows.map((r) => [r.id, r.action]), [
    ['website-chat', 'fix now'], ['cv-ranking', 'not ready'], ['invoice-match', 'not ready'],
    ['ticket-labels', 'review'], ['outage-summary', 'none'], ['renewal-drafts', 'none'],
  ]);
  assert.equal(result.toFix, 4);
});

test('the weekly message names a person on every line, and says so when all is fine', () => {
  const text = weeklySummary(checkRegister(agents, TODAY, cfg));
  assert.match(text, /^4 of 6 agents need something this week\./);
  for (const line of text.split('\n').filter((l) => l.startsWith('- '))) assert.match(line, /^- [a-z-]+ \([^)]+\): .+/);
  assert.match(weeklySummary(checkRegister([agent()], TODAY, cfg)), /Nothing to do this week/);
});
