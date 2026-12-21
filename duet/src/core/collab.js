'use strict';
// Lets the two agents talk: each reply can carry messages for the other agent,
// and a "task together" loop runs lead → reviewer → lead … until the reviewer approves.
const LABEL = { claude: 'Claude', codex: 'ChatGPT' };
const HANDLE = { claude: '@claude', codex: '@chatgpt' };
const OTHER = { claude: 'codex', codex: 'claude' };

// role: 'main' (talks to the user, can delegate) or 'background' (works for the main agent).
function preamble(agent, role = 'main') {
  const other = OTHER[agent];
  if (role === 'background') {
    return `You are ${LABEL[agent]}, running in the background for ${LABEL[other]}, which is chatting with the user in the same project. ` +
      `Do what ${LABEL[other]} asks. Your whole reply is sent back to ${LABEL[other]} automatically, so keep it focused on the result.`;
  }
  return `You are ${LABEL[agent]}, chatting with the user. ${LABEL[other]} runs in the background in the same project and can work in parallel. ` +
    `To hand it a task or question, write a line starting with "${HANDLE[other]}:" followed by the request ` +
    `(it may continue on the following lines until a blank line). Its reply comes back to you. Delegate only when it helps.`;
}

// Pull "@chatgpt: …" / "@claude: …" messages out of a reply, addressed to `to`.
function extractMessages(text, to) {
  const out = [];
  let cur = null;
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*@(claude|chatgpt)\s*:\s*(.*)$/i.exec(line);
    if (m) {
      if (cur) out.push(cur);
      cur = HANDLE[to] === '@' + m[1].toLowerCase() ? [m[2]] : null;
    } else if (!line.trim()) { if (cur) out.push(cur); cur = null; }
    else if (cur) cur.push(line);
  }
  if (cur) out.push(cur);
  return out.map(l => l.join('\n').trim()).filter(Boolean);
}

function leadPrompt(task, round, feedback) {
  if (round === 0) return `TASK (you are the lead, ${'the other agent'} will review your work):\n${task}\n\nDo the task. End with a short summary of what you changed.`;
  return `Your reviewer replied:\n${feedback}\n\nAddress the feedback, then summarise what you changed.`;
}

function reviewPrompt(task, work) {
  return `TASK under review:\n${task}\n\nThe lead's latest work:\n${work}\n\n` +
    'Check the work (look at the files if needed). If it fully completes the task, reply with APPROVED on the first line. ' +
    'Otherwise list concrete problems to fix.';
}

const approved = text => /^\s*\**APPROVED\b/i.test(text);

module.exports = { LABEL, OTHER, preamble, extractMessages, leadPrompt, reviewPrompt, approved };
