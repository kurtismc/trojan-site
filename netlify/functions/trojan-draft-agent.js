const DEFAULT_MODEL = process.env.TROJAN_AGENT_MODEL || 'gpt-4o-mini';

function json(statusCode, body) {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store'
    },
    body: JSON.stringify(body)
  };
}

function compactSections(context) {
  const sections = Array.isArray(context?.sections) ? context.sections : [];
  return sections
    .filter(section => section && section.title && section.text)
    .map(section => `## ${section.title}\n${String(section.text).slice(0, 4500)}`)
    .join('\n\n');
}

function normalize(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function findOpponentRoute(prompt, context) {
  const p = normalize(prompt);
  if (!/\b(scout|report|opponent|prep|breakdown)\b/.test(p)) return null;
  const links = Array.isArray(context?.links) ? context.links : [];
  const opponentLinks = links.filter(link => /\/opponents\/[^/]+\/?$/i.test(String(link.href || '')));
  for (const link of opponentLinks) {
    const linkText = normalize(link.text);
    const slugText = normalize(String(link.href).match(/\/opponents\/([^/]+)\/?$/i)?.[1] || '');
    const tokens = [...new Set([...linkText.split(' '), ...slugText.split(' ')].filter(t => t.length >= 4))];
    if (tokens.some(token => p.includes(token))) {
      return link;
    }
  }
  return null;
}

function screenContext(context) {
  const parts = [
    `Page title: ${context?.pageTitle || 'Unknown'}`,
    `Page type: ${context?.pageType || 'Unknown'}`,
    `Page URL: ${context?.pageUrl || 'Unknown'}`
  ];
  if (context?.selectedText) {
    parts.push(`Selected text:\n${String(context.selectedText).slice(0, 3000)}`);
  }
  if (context?.activeSection?.text) {
    parts.push(`Active section: ${context.activeSection.title || 'Untitled'}\n${String(context.activeSection.text).slice(0, 4500)}`);
  }
  const links = Array.isArray(context?.links) ? context.links : [];
  if (links.length) {
    parts.push(`Visible links:\n${links.slice(0, 80).map(link => `- ${link.text}: ${link.href}`).join('\n')}`);
  }
  return parts.join('\n\n');
}

function pageLabel(context) {
  return context?.pageTitle || context?.opponentName || 'this page';
}

function offlineResponse(context) {
  const pageTitle = pageLabel(context);
  const sections = Array.isArray(context?.sections) ? context.sections.map(s => s.title).filter(Boolean).slice(0, 8) : [];
  return [
    `Trojan needs its reasoning model connected for that.`,
    ``,
    `I can see the current page context (${pageTitle}${sections.length ? `: ${sections.join(', ')}` : ''}), but the live site does not have an LLM configured yet. A canned fallback would be misleading here because your question needs a real read of the specific scout text, not a template answer.`,
    ``,
    `Next step: configure Azure OpenAI or OpenAI environment variables for the Netlify function. Then this same page context will produce the dynamic coaching POV you are describing.`
  ].join('\n');
}

function offlineRouteResponse(route, context) {
  const pageTitle = pageLabel(context);
  return [
    `I found the scout route from the current page.`,
    ``,
    `${route.text}: ${route.href}`,
    ``,
    `I cannot summarize or debate that scout until the reasoning model is connected, but this is the right next page to open from ${pageTitle}. Once the model is connected, I should be able to answer the actual scout question directly instead of only routing you.`
  ].join('\n');
}

function formatHistory(history) {
  if (!Array.isArray(history)) return '';
  return history
    .slice(-8)
    .filter(item => item && item.text)
    .map(item => `${item.role || 'coach'}: ${String(item.text).slice(0, 1000)}`)
    .join('\n');
}

function systemPrompt(context) {
  return [
    `You are Trojan, a SAIT Trojans men's basketball scouting assistant.`,
    `You are a persistent, page-aware agent across the Trojan site.`,
    `Your job is to answer context-rich dynamic coach questions about whatever is on the user's current screen.`,
    `Do not use canned tactical templates. Do not overfit to examples. Reason from the supplied page context, selected text, active section, and recent thread.`,
    `Answer as a staff-room thought partner first. The user may ask "what if..." or challenge a scout claim. Give a real point of view in chat, with tradeoffs and a recommendation.`,
    `Do not offer capture buttons or write-back actions. If the coach wants to preserve the discussion, the UI can copy the chat thread.`,
    `Do not claim to update files or publish changes.`,
    `Use basketball-specific language and tie recommendations to scout, practice, personnel, film, systems, or player communication workflow.`,
    `Do not invent facts beyond the supplied page context. If film confirmation is needed, say so.`,
    ``,
    `Response shape:`,
    `1. Direct answer / point of view.`,
    `2. Why, grounded in the current screen context.`,
    `3. Tradeoff or risk.`,
    `4. Practical next check or follow-up question if needed.`,
    ``,
    `Current page: ${context?.pageTitle || context?.opponentName || 'Unknown'}`,
    `Page type: ${context?.pageType || 'Unknown'}`
  ].join('\n');
}

async function callAzureOpenAI(prompt, contextText, historyText) {
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT;
  const apiKey = process.env.AZURE_OPENAI_API_KEY;
  const deployment = process.env.AZURE_OPENAI_DEPLOYMENT;
  if (!endpoint || !apiKey || !deployment) return null;

  const url = `${endpoint.replace(/\/$/, '')}/openai/deployments/${deployment}/chat/completions?api-version=${process.env.AZURE_OPENAI_API_VERSION || '2024-02-15-preview'}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'api-key': apiKey
    },
    body: JSON.stringify({
      messages: [
        { role: 'system', content: systemPrompt(contextText.context) },
        { role: 'user', content: `Recent thread:\n${historyText || 'No prior thread.'}\n\nCurrent screen:\n${screenContext(contextText.context)}\n\nPage sections:\n${contextText.sections}\n\nCoach input:\n${prompt}` }
      ],
      max_completion_tokens: 900
    })
  });
  if (!response.ok) throw new Error(`Azure OpenAI request failed: ${response.status}`);
  const data = await response.json();
  return data.choices?.[0]?.message?.content || null;
}

async function callOpenAI(prompt, contextText, historyText) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: DEFAULT_MODEL,
      messages: [
        { role: 'system', content: systemPrompt(contextText.context) },
        { role: 'user', content: `Recent thread:\n${historyText || 'No prior thread.'}\n\nCurrent screen:\n${screenContext(contextText.context)}\n\nPage sections:\n${contextText.sections}\n\nCoach input:\n${prompt}` }
      ],
      max_completion_tokens: 900
    })
  });
  if (!response.ok) throw new Error(`OpenAI request failed: ${response.status}`);
  const data = await response.json();
  return data.choices?.[0]?.message?.content || null;
}

exports.handler = async event => {
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch (error) {
    return json(400, { error: 'Invalid JSON body' });
  }

  const prompt = String(payload.prompt || '').trim();
  const context = payload.context || {};
  const historyText = formatHistory(payload.history);
  if (!prompt) {
    return json(400, { error: 'Coach prompt is required' });
  }

  const contextText = { context, sections: compactSections(context) };
  try {
    const route = findOpponentRoute(prompt, context);
    const aiDraft = await callAzureOpenAI(prompt, contextText, historyText) || await callOpenAI(prompt, contextText, historyText);
    const response = aiDraft || (route ? offlineRouteResponse(route, context) : offlineResponse(context));
    return json(200, {
      mode: aiDraft ? 'agent-pov' : 'pov-fallback',
      needsModel: !aiDraft,
      response,
      draft: response
    });
  } catch (error) {
    return json(502, { error: error.message });
  }
};
