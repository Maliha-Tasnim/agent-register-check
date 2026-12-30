'use strict';
// npm run build: writes n8n/agent-register-check.workflow.json, ready to import into n8n.
// The Code nodes are made from the tested files in src/. Change src/ and build again; don't edit the nodes in n8n.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'agent-register-check.workflow.json');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').trim();
const json = (file) => JSON.parse(read(file));

// ---------- src/ files into one Code node ----------

const NEEDS = { config: [], rules: [], check: ['rules'], message: ['rules'], draft: ['rules'] };
const strip = (code) => code.split('\n').filter((line) => line.trim() !== '' && !line.trim().startsWith('//')).join('\n');

function bundle(modules) {
  const order = [];
  const add = (name) => {
    if (order.includes(name)) return;
    NEEDS[name].forEach(add);
    order.push(name);
  };
  modules.forEach(add);
  return [
    '// ---- Built from src/ by n8n/build-workflow.js. Do not edit here. ----',
    'const __files = {};',
    'const __done = {};',
    'function load(name) {',
    "  const key = name.replace('./', '');",
    '  if (!__done[key]) { __done[key] = { exports: {} }; __files[key](__done[key], load); }',
    '  return __done[key].exports;',
    '}',
    ...order.map((name) => `__files['${name}'] = function (module, require) {\n${strip(read(`src/${name}.js`))}\n};`),
  ].join('\n');
}

// ---------- nodes ----------

const uuid = (seed) => {
  const h = crypto.createHash('sha1').update(`agent-register-check:${seed}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const node = (name, type, typeVersion, position, parameters, extra = {}) => ({ parameters, id: uuid(name), name, type, typeVersion, position, ...extra });

// The node's own lines come first, so they are what you see when you open it. The built files follow.
function code(name, position, modules, body) {
  const own = body.trim().split('\n').map((line) => (line ? `  ${line}` : line)).join('\n');
  return node(name, 'n8n-nodes-base.code', 2, position, { jsCode: `async function main() {\n${own}\n}\n\n${bundle(modules)}\n\nreturn main();\n` });
}

const CREDS = {
  intake: { httpHeaderAuth: { id: 'REPLACE_intake_secret', name: 'Request form secret (header X-Register-Key)' } },
  anthropic: { httpHeaderAuth: { id: 'REPLACE_anthropic_key', name: 'Anthropic API key (header x-api-key)' } },
  slack: { httpHeaderAuth: { id: 'REPLACE_slack_bot', name: 'Slack bot token (header Authorization)' } },
};

function http(name, position, url, credential, body, extra = {}, headers = {}) {
  const parameters = { method: 'POST', url, authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth' };
  if (Object.keys(headers).length) {
    parameters.sendHeaders = true;
    parameters.headerParameters = { parameters: Object.entries(headers).map(([n, value]) => ({ name: n, value })) };
  }
  Object.assign(parameters, { sendBody: true, specifyBody: 'json', jsonBody: body, options: { timeout: 30000 } });
  return node(name, 'n8n-nodes-base.httpRequest', 4.2, position, parameters, { credentials: CREDS[credential], retryOnFail: true, maxTries: 3, waitBetweenTries: 2000, ...extra });
}

const slack = (name, position) => http(name, position, 'https://slack.com/api/chat.postMessage', 'slack', '={{ JSON.stringify({ channel: $json.channel, text: $json.text }) }}');
const note = (key, position, width, height, content, color) => node(`Note: ${key}`, 'n8n-nodes-base.stickyNote', 1, position, { content, width, height, ...(color ? { color } : {}) });

function build() {
  const nodes = [
    // 1. Every Monday
    node('Mondays 08:00', 'n8n-nodes-base.scheduleTrigger', 1.2, [0, 300], { rule: { interval: [{ field: 'cronExpression', expression: '0 8 * * 1' }] } }),
    node('Load the register', 'n8n-nodes-base.code', 2, [240, 300], {
      jsCode: `// Made-up records. In a real set-up, replace this node with a call to the platform that holds the register.\nconst agents = ${JSON.stringify(json('data/agents.json'), null, 2)};\nreturn [{ json: { agents } }];\n`,
    }),
    code('Check every agent', [480, 300], ['config', 'check', 'message'], `
const cfg = load('config');
const { checkRegister } = load('check');
const { weeklySummary } = load('message');
const today = cfg.demoDate ? Date.parse(cfg.demoDate) : Date.now();
const result = checkRegister($input.first().json.agents, today, cfg);
return [{ json: { ...result, channel: cfg.slackChannel, text: weeklySummary(result) } }];`),
    node('Anything to fix?', 'n8n-nodes-base.if', 2, [720, 300], {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' },
        conditions: [{ id: uuid('if'), leftValue: '={{ $json.toFix > 0 }}', rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
        combinator: 'and',
      },
      options: {},
    }),
    slack('Post the summary', [960, 300]),

    // 2. A new request
    node('New agent request', 'n8n-nodes-base.webhook', 2, [0, 720], { httpMethod: 'POST', path: 'new-agent-request', authentication: 'headerAuth', options: {} }, { webhookId: uuid('webhook'), credentials: CREDS.intake }),
    code('Build the AI request', [240, 720], ['config', 'draft'], `
const { buildRequest } = load('draft');
const ai = buildRequest($input.first().json.body, load('config'));
// An empty request stops here.
return ai ? [{ json: { ai } }] : [];`),
    http('Draft with Claude', [480, 720], 'https://api.anthropic.com/v1/messages', 'anthropic', '={{ JSON.stringify($json.ai) }}', { onError: 'continueRegularOutput' }, { 'anthropic-version': '2026-10-21' }),
    code('Check the draft', [720, 720], ['config', 'check', 'draft', 'message'], `
const cfg = load('config');
const { checkAgent } = load('check');
const { readDraft } = load('draft');
const { requestMessage } = load('message');
// If the call failed, readDraft leaves every question open for a person.
const draft = readDraft($input.first().json, $('New agent request').first().json.body);
const today = cfg.demoDate ? Date.parse(cfg.demoDate) : Date.now();
const checked = checkAgent(draft, today, cfg);
return [{ json: { draft, checked, channel: cfg.slackChannel, text: requestMessage(draft, checked) } }];`),
    slack('Ask a person in Slack', [960, 720]),

    node('Check Slack reply', 'n8n-nodes-base.code', 2, [1200, 500], {
      jsCode: '// Slack answers errors with "ok: false" and a normal status, so a failed post would go unnoticed without this.\nconst failed = $input.all().filter((item) => item.json.ok !== true);\nif (failed.length) throw new Error(`Slack did not accept the message: ${failed[0].json.error || \'no reason given\'}`);\nreturn [];\n',
    }),

    note('overview', [-40, -140], 1420, 180, '## Agent register check\nEvery Monday the register is checked against the rules, and Slack gets one message with names and next steps. A new request is drafted by AI, checked by the same rules, and waits for a person.\n\nAll records are made up. The logic is in the Code nodes, built from the tested files in `src/`.', 7),
    note('weekly', [-40, 160], 1160, 100, '### 1. Every Monday: what is missing, and who fixes it\nNo AI in this part. The same answers always give the same result.'),
    note('request', [-40, 580], 1160, 100, '### 2. A new agent request: AI drafts, a person decides\nThe AI never sets the owner, the EU AI Act class or the go-live decision.'),
  ];
  const to = (names) => ({ main: [names.map((name) => ({ node: name, type: 'main', index: 0 }))] });
  return {
    name: 'Agent register check (sample)',
    nodes,
    connections: {
      'Mondays 08:00': to(['Load the register']),
      'Load the register': to(['Check every agent']),
      'Check every agent': to(['Anything to fix?']),
      'Anything to fix?': to(['Post the summary']),
      'Post the summary': to(['Check Slack reply']),
      'New agent request': to(['Build the AI request']),
      'Build the AI request': to(['Draft with Claude']),
      'Draft with Claude': to(['Check the draft']),
      'Check the draft': to(['Ask a person in Slack']),
      'Ask a person in Slack': to(['Check Slack reply']),
    },
    // Pinned demo answers: the workflow runs in the editor without any account or key.
    pinData: {
      'New agent request': [{ json: { headers: {}, params: {}, query: {}, body: json('data/request.json') } }],
      'Draft with Claude': [{ json: json('data/demo-ai-reply.json') }],
      'Post the summary': [{ json: { ok: true } }],
      'Ask a person in Slack': [{ json: { ok: true } }],
    },
    settings: { executionOrder: 'v1', timezone: 'Europe/Helsinki' },
    active: false,
    tags: [],
  };
}

const serialize = (workflow) => `${JSON.stringify(workflow, null, 2)}\n`;
if (require.main === module) {
  const wf = build();
  fs.writeFileSync(OUT, serialize(wf));
  console.log(`Wrote ${path.relative(process.cwd(), OUT)}: ${wf.nodes.filter((n) => !n.type.endsWith('stickyNote')).length} nodes.`);
}
module.exports = { build, serialize, OUT };
