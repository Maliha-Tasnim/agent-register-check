'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const cfg = require('../src/config');
const agents = require('../data/agents.json');
const { checkRegister } = require('../src/check');
const { weeklySummary } = require('../src/message');
const { build, serialize, OUT } = require('../n8n/build-workflow');
const { runWorkflow } = require('./helpers/run-workflow');

const wf = build();
const start = () => [{ json: {} }];
const demo = wf.pinData;

test('the workflow file matches src/ (run npm run build after a change)', () => assert.equal(fs.readFileSync(OUT, 'utf8'), serialize(wf)));

test('every connection leads to a node, and every node is reached', () => {
  const names = wf.nodes.filter((n) => !n.type.endsWith('stickyNote')).map((n) => n.name);
  const targets = Object.values(wf.connections).flatMap((c) => c.main.flat().map((t) => t.node));
  for (const name of [...Object.keys(wf.connections), ...targets, ...Object.keys(wf.pinData)]) assert.ok(names.includes(name), name);
  for (const name of names) assert.ok(targets.includes(name) || ['Mondays 08:00', 'New agent request'].includes(name), name);
});

test('Monday: the built nodes send the same message as src/', async () => {
  const sent = [];
  await runWorkflow(wf, 'Mondays 08:00', start(), async (request) => { sent.push(request); return { ok: true }; });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.channel, cfg.slackChannel);
  assert.equal(sent[0].body.text, weeklySummary(checkRegister(agents, Date.parse(cfg.demoDate), cfg)));
});

test('a request: drafted by AI, checked by the rules, sent to a person', async () => {
  const sent = [];
  await runWorkflow(wf, 'New agent request', demo['New agent request'], async (request) => {
    sent.push(request);
    return request.node === 'Draft with Claude' ? demo['Draft with Claude'][0].json : { ok: true };
  });
  assert.deepEqual(sent.map((r) => r.node), ['Draft with Claude', 'Ask a person in Slack']);
  assert.ok(!('temperature' in sent[0].body));
  assert.match(sent[1].body.text, /Who sees or talks to it\? \*not clear, please ask\*/);
  assert.match(sent[1].body.text, /Nothing is in the register until a person checks/);
});

test('a request still reaches a person when the AI call fails', async () => {
  const sent = [];
  await runWorkflow(wf, 'New agent request', demo['New agent request'], async (request) => {
    if (request.node === 'Draft with Claude') throw new Error('timeout');
    sent.push(request);
    return { ok: true };
  });
  assert.equal(sent[0].body.text.match(/not clear, please ask/g).length, 5);
});

test('a message Slack refuses is an error, not silence', async () => {
  await assert.rejects(runWorkflow(wf, 'Mondays 08:00', start(), async () => ({ ok: false, error: 'channel_not_found' })), /channel_not_found/);
});
