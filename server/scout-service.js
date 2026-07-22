import fs from 'node:fs/promises';
import path from 'node:path';

const contentRoot = process.env.HOOPS_COACH_CONTENT_DIR || path.resolve(process.cwd(), '..', 'hoops-coach');
const opponentsRoot = path.join(contentRoot, 'opponents');

async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function compactMarkdown(markdown, limit = 4000) {
  return String(markdown || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, limit);
}

export async function listAvailableOpponents() {
  if (!(await exists(opponentsRoot))) return [];
  const entries = await fs.readdir(opponentsRoot, { withFileTypes: true });
  return entries
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort();
}

export async function getScoutSummary(opponentSlug) {
  const scoutDir = path.join(opponentsRoot, opponentSlug, 'scouts');
  if (!(await exists(scoutDir))) return null;

  const files = (await fs.readdir(scoutDir))
    .filter(file => file.endsWith('.md'))
    .sort()
    .reverse();

  if (!files.length) return null;

  const latestFile = files[0];
  const markdown = await fs.readFile(path.join(scoutDir, latestFile), 'utf8');
  return {
    opponentSlug,
    file: latestFile,
    markdown: compactMarkdown(markdown)
  };
}

function buildScreenContext(context) {
  const sections = Array.isArray(context.sections) ? context.sections : [];
  const sectionText = sections
    .filter(section => section?.title && section?.text)
    .slice(0, 8)
    .map(section => `## ${section.title}\n${String(section.text).slice(0, 3000)}`)
    .join('\n\n');

  return [
    `Page title: ${context.pageTitle || 'Unknown'}`,
    `Page type: ${context.pageType || 'Unknown'}`,
    context.selectedText ? `Selected text:\n${String(context.selectedText).slice(0, 2000)}` : '',
    context.activeSection?.text ? `Active section: ${context.activeSection.title || 'Untitled'}\n${String(context.activeSection.text).slice(0, 3000)}` : '',
    sectionText ? `Visible page sections:\n${sectionText}` : ''
  ].filter(Boolean).join('\n\n');
}

async function callAzureOpenAI({ prompt, context, history }) {
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT;
  const apiKey = process.env.AZURE_OPENAI_API_KEY;
  const deployment = process.env.AZURE_OPENAI_DEPLOYMENT;
  const apiVersion = process.env.AZURE_OPENAI_API_VERSION || '2025-01-01-preview';

  if (!endpoint || !apiKey || !deployment) return null;

  const response = await fetch(
    `${endpoint.replace(/\/$/, '')}/openai/deployments/${deployment}/chat/completions?api-version=${apiVersion}`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'api-key': apiKey
      },
      body: JSON.stringify({
        messages: [
          {
            role: 'system',
            content: [
              'You are Trojan, a SAIT Trojans basketball scouting assistant.',
              'Answer context-rich questions about the current screen.',
              'Reason from the supplied page context, selected text, active section, and thread.',
              'Use concrete basketball language. If the evidence is thin, say what must be checked.'
            ].join('\n')
          },
          {
            role: 'user',
            content: [
              `Recent thread:\n${JSON.stringify(history || []).slice(0, 3000)}`,
              `Current screen:\n${buildScreenContext(context || {})}`,
              `Coach question:\n${prompt}`
            ].join('\n\n')
          }
        ],
        max_completion_tokens: 900
      })
    }
  );

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Azure OpenAI request failed: ${response.status} ${text}`);
  }

  const json = await response.json();
  return json.choices?.[0]?.message?.content || null;
}

export async function answerCoachQuestion({ prompt, context, history }) {
  const aiResponse = await callAzureOpenAI({ prompt, context, history });
  if (aiResponse) {
    return {
      mode: 'agent',
      needsModel: false,
      response: aiResponse
    };
  }

  return {
    mode: 'offline',
    needsModel: true,
    response: [
      'Trojan can see the page context, but the Azure OpenAI key is not configured yet.',
      '',
      'Once the key is configured, this endpoint will answer from the selected text, active section, visible page content, and recent chat thread.'
    ].join('\n')
  };
}
