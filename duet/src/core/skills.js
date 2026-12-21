'use strict';
// Finds Claude skills (~/.claude/skills/*/SKILL.md) and Codex skills/prompts
// (~/.codex/skills/*/SKILL.md, ~/.codex/prompts/*.md) so either agent can use them.
const fs = require('fs');
const path = require('path');

function frontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
  }
  return { meta, body: m[2] };
}

function readDirSkills(dir, source) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name, 'SKILL.md');
    if (!fs.existsSync(file)) continue;
    const { meta, body } = frontmatter(fs.readFileSync(file, 'utf8'));
    out.push({ id: `${source}:${name}`, name: meta.name || name, description: meta.description || '', source, body, file });
  }
  return out;
}

function readPrompts(dir, source) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.md')).map(f => {
    const file = path.join(dir, f);
    const { meta, body } = frontmatter(fs.readFileSync(file, 'utf8'));
    const name = f.replace(/\.md$/, '');
    return { id: `${source}:${name}`, name, description: meta.description || '', source, body, file };
  });
}

function loadSkills(home, cwd) {
  const list = [
    ...readDirSkills(path.join(home, '.claude', 'skills'), 'claude'),
    ...readDirSkills(path.join(home, '.codex', 'skills'), 'codex'),
    ...readPrompts(path.join(home, '.codex', 'prompts'), 'codex'),
  ];
  if (cwd) list.push(...readDirSkills(path.join(cwd, '.claude', 'skills'), 'claude'));
  return list;
}

// Prepend selected skills to a prompt so the other agent can follow them too.
function withSkills(prompt, skills) {
  if (!skills.length) return prompt;
  const blocks = skills.map(s => `## Skill: ${s.name}\n${s.description ? s.description + '\n' : ''}${s.body.trim()}`);
  return `Follow these skills where they apply:\n\n${blocks.join('\n\n')}\n\n---\n\n${prompt}`;
}

module.exports = { frontmatter, loadSkills, withSkills };
