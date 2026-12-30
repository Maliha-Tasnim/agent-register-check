'use strict';
// The check itself: which controls an agent needs, what is missing, and whether it may go live.

const { QUESTIONS, CONTROLS, RULES } = require('./rules');

const DAY = 24 * 60 * 60 * 1000;
const STATUSES = ['proposed', 'trial', 'live', 'retired'];
const ORDER = { high: 0, medium: 1, low: 2 };

// Questions nobody has answered, or answered with something that is not on the list.
function openQuestions(agent) {
  const answers = agent.answers || {};
  return Object.keys(QUESTIONS).filter((q) => !QUESTIONS[q].answers.includes(answers[q]));
}

// The rules an agent triggers, and the controls they add. An open question triggers nothing: it blocks go-live instead.
function neededControls(agent) {
  const needed = new Map();
  for (const rule of RULES) {
    if (!rule.is.includes((agent.answers || {})[rule.question])) continue;
    for (const id of rule.needs) {
      if (!needed.has(id)) needed.set(id, []);
      needed.get(id).push(rule.id);
    }
  }
  return [...needed].map(([id, rules]) => ({ id, name: CONTROLS[id].name, evidence: CONTROLS[id].evidence, rules }));
}

// How closely people should watch it. This is not the EU AI Act risk class, which a person sets.
function attention(agent) {
  const a = agent.answers || {};
  if (a.aboutPeople === 'supports' || a.aboutPeople === 'decides' || a.personalData === 'sensitive') return 'high';
  if (a.acts === 'change' || a.exposure === 'customers' || a.exposure === 'public') return 'medium';
  return 'low';
}

const has = (value) => typeof value === 'string' && value.trim() !== '';

// A status that is not on the list counts as live. It is safer to check an agent too often than to miss one in use.
const isLive = (agent) => agent.status === 'live' || !STATUSES.includes(agent.status);

// The four go-live questions: who owns it, what data it sees, what it may change, and how it was tested.
function goLive(agent, cfg) {
  const reasons = [];
  if (!STATUSES.includes(agent.status)) reasons.push('status is not on the list');
  if (!has(agent.owner)) reasons.push('no owner');
  const open = openQuestions(agent);
  if (open.length) reasons.push(`not answered: ${open.map((q) => QUESTIONS[q].ask).join(' ')}`);
  const missing = missingEvidence(agent).map((control) => control.name);
  if (missing.length === 1) reasons.push(`no evidence for "${missing[0]}"`);
  if (missing.length > 1) reasons.push(`no evidence for ${missing.length} controls`);
  const test = agent.tested || {};
  const cases = Number(test.pastCases) || 0;
  if (cases < cfg.minTestCases) reasons.push(cases ? `tested on only ${cases} past cases` : 'not tested on past cases');
  else if (test.what !== 'whole agent') reasons.push('only the model was tested, not the whole agent');
  return { ready: reasons.length === 0, reasons, missing };
}

function missingEvidence(agent) {
  const evidence = agent.evidence || {};
  return neededControls(agent).filter((control) => !has(evidence[control.id]));
}

// Infinity means there is no usable review date: none, a typo, or a day that has not happened yet.
function daysOverdue(agent, todayMs, cfg) {
  if (!isLive(agent)) return 0;
  const reviewed = Date.parse(agent.lastReview);
  if (Number.isNaN(reviewed) || reviewed > todayMs) return Infinity;
  const due = reviewed + cfg.reviewEvery[attention(agent)] * DAY;
  return Math.max(0, Math.floor((todayMs - due) / DAY));
}

function checkAgent(agent, todayMs, cfg) {
  const gate = goLive(agent, cfg);
  const overdue = daysOverdue(agent, todayMs, cfg);
  let action = 'none';
  if (isLive(agent) && !gate.ready) action = 'fix now';
  else if (!gate.ready) action = 'not ready';
  else if (overdue) action = 'review';
  return {
    id: agent.id,
    job: agent.job,
    status: agent.status,
    owner: has(agent.owner) ? agent.owner : null,
    sendTo: has(agent.owner) ? agent.owner : cfg.governanceLead,
    attention: attention(agent),
    controls: neededControls(agent).map((c) => c.id),
    reasons: gate.reasons,
    missing: gate.missing,
    overdue: overdue === Infinity ? 'no review date' : overdue,
    action,
  };
}

// The whole register, without retired agents. Live agents with gaps come first, then by how much attention they need.
function checkRegister(agents, todayMs, cfg) {
  const rank = { 'fix now': 0, 'not ready': 1, review: 2, none: 3 };
  const inUse = agents.filter((agent) => agent.status !== 'retired');
  const rows = inUse.map((agent) => checkAgent(agent, todayMs, cfg));
  // Two records with one id: nobody can tell which one is right, so both are flagged.
  for (const row of rows) {
    if (rows.filter((other) => other.id === row.id).length > 1) {
      row.reasons.push('another record has the same id');
      if (row.action === 'none' || row.action === 'review') row.action = row.status === 'live' ? 'fix now' : 'not ready';
    }
  }
  rows.sort((x, y) => rank[x.action] - rank[y.action] || ORDER[x.attention] - ORDER[y.attention] || String(x.id).localeCompare(String(y.id)));
  return { rows, total: rows.length, toFix: rows.filter((r) => r.action !== 'none').length };
}

module.exports = { STATUSES, openQuestions, neededControls, missingEvidence, attention, goLive, daysOverdue, checkAgent, checkRegister };
