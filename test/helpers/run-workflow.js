'use strict';
// A tiny stand-in for n8n: follows the connections and runs the Code and IF nodes exactly as built. HTTP nodes are
// answered by the test. Checked by hand after importing: credentials, real API answers and n8n's own retries.

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

async function runWorkflow(wf, trigger, items, http) {
  const nodes = Object.fromEntries(wf.nodes.map((n) => [n.name, n]));
  const out = {};
  const $ = (name) => {
    if (!nodes[name]) throw new Error(`No node called ${name}`);
    return { first: () => out[name][0] };
  };
  const expr = (value, item) => (value.startsWith('={{') ? new Function('$json', `return (${value.slice(3, -2)});`)(item.json) : value);

  async function step(name, input) {
    const node = nodes[name];
    let result = input;
    if (node.type.endsWith('.code')) {
      result = await new AsyncFunction('$', '$input', node.parameters.jsCode)($, { first: () => input[0], all: () => input });
    } else if (node.type.endsWith('.if')) {
      result = input.filter((item) => expr(node.parameters.conditions.conditions[0].leftValue, item) === true);
    } else if (node.type.endsWith('.httpRequest')) {
      result = [];
      for (const item of input) {
        const request = { node: name, url: node.parameters.url, body: JSON.parse(expr(node.parameters.jsonBody, item)) };
        try {
          result.push({ json: await http(request) });
        } catch (err) {
          if (node.onError !== 'continueRegularOutput') throw err;
          result.push({ json: { error: { message: err.message } } });
        }
      }
    }
    out[name] = result;
    if (!result.length) return;
    for (const branch of (wf.connections[name] || { main: [] }).main) for (const next of branch) await step(next.node, result);
  }

  await step(trigger, items);
  return out;
}

module.exports = { runWorkflow };
