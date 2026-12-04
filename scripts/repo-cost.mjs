// Prints this repo's lines of code and what its Claude Code sessions would cost at API prices.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

// Dollars per million tokens: [input, output, cache read]. Cache writes are 1.25x input (5 minutes)
// or 2x (1 hour). Update from https://platform.claude.com/docs/en/about-claude/pricing.
const PRICES = {
  'claude-fable-5-2': [8, 40, 0.2],
  'claude-fable-5-1': [10, 50, 0.25],
  'claude-opus-5-5': [4, 20, 0.2],
  'claude-opus-5': [5, 25, 0.5],
  'claude-sonnet-5-5': [2, 10, 0.1],
  'claude-sonnet-5': [2, 10, 0.2],
  'claude-haiku-5-5': [0.1, 0.5, 0.01],
};
const CODE = /\.(ts|tsx|css|mjs|html)$/;
const APP = ['src', 'shared', 'server', 'index.html'];
const ROOT = resolve(import.meta.dirname, '..');

/** Non-blank lines of committed code, by top-level folder. */
function countLines() {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' });
  const lines = {};
  for (const file of files.split('\0')) {
    const path = join(ROOT, file);
    if (!CODE.test(file) || !existsSync(path)) continue;
    const area = file.split('/')[0];
    const count = readFileSync(path, 'utf8')
      .split('\n')
      .filter(line => line.trim()).length;
    lines[area] = (lines[area] ?? 0) + count;
  }
  return lines;
}

/** One message per API response: logs repeat a response once for each block in it. */
function readResponses() {
  const config = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
  const logs = join(config, 'projects', ROOT.replace(/[^a-zA-Z0-9]/g, '-'));
  const responses = new Map();
  let first = '';
  const files = existsSync(logs) ? readdirSync(logs, { recursive: true }) : [];
  for (const file of files) {
    if (!file.endsWith('.jsonl')) continue;
    for (const line of readFileSync(join(logs, file), 'utf8').split('\n')) {
      if (!line.includes('"usage"')) continue;
      try {
        const { message, timestamp } = JSON.parse(line);
        if (!message?.usage || !message.model || message.model === '<synthetic>') continue;
        if (timestamp && (!first || timestamp < first)) first = timestamp;
        responses.set(message.id, message);
      } catch {
        // A session still being written can end in half a line.
      }
    }
  }
  return { responses: [...responses.values()], first };
}

/** API price of one response, in dollars; NaN if the model has no price above. */
function cost({ model, usage }) {
  const price = PRICES[model.replace(/-\d{8}$/, '')];
  if (!price) return Number.NaN;
  const [input, output, read] = price;
  const written = usage.cache_creation_input_tokens ?? 0;
  const hour = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const total =
    usage.input_tokens * input +
    usage.output_tokens * output +
    (usage.cache_read_input_tokens ?? 0) * read +
    (written - hour) * input * 1.25 +
    hour * input * 2;
  return (total / 1e6) * (usage.speed === 'fast' ? 2 : 1);
}

const row = (name, value) => console.log(`  ${name.padEnd(22)}${value.padStart(16)}`);
const number = value => value.toLocaleString('en-US');
const dollars = value => (Number.isNaN(value) ? 'no price set' : `$${value.toFixed(2)}`);
const sum = values => values.reduce((total, value) => total + value, 0);

const lines = countLines();
console.log('Lines of code (non-blank)');
for (const [area, count] of Object.entries(lines).sort((a, b) => b[1] - a[1])) row(area, number(count));
row('App only', number(sum(APP.map(area => lines[area] ?? 0))));
row('Total', number(sum(Object.values(lines))));

const { responses, first } = readResponses();
console.log(`\nClaude tokens at API prices (logs since ${first.slice(0, 10) || 'never'})`);
const models = {};
for (const message of responses) models[message.model] = (models[message.model] ?? 0) + cost(message);
for (const [model, value] of Object.entries(models)) row(model, dollars(value));
const tokens = responses.map(
  ({ usage }) =>
    usage.input_tokens +
    usage.output_tokens +
    (usage.cache_read_input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0),
);
row('Tokens', number(sum(tokens)));
row('Total', dollars(sum(Object.values(models).filter(value => !Number.isNaN(value)))));
