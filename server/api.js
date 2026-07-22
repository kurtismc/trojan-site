import cors from 'cors';
import 'dotenv/config';
import express from 'express';
import {
  answerCoachQuestion,
  getScoutSummary,
  listAvailableOpponents
} from './scout-service.js';

const app = express();
const port = Number(process.env.PORT || 3000);

app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'trojan-agent-api',
    modelConfigured: Boolean(
      process.env.AZURE_OPENAI_ENDPOINT &&
      process.env.AZURE_OPENAI_API_KEY &&
      process.env.AZURE_OPENAI_DEPLOYMENT
    )
  });
});

app.get('/api/opponents', async (_req, res, next) => {
  try {
    res.json({ opponents: await listAvailableOpponents() });
  } catch (error) {
    next(error);
  }
});

app.get('/api/scout/:opponentSlug', async (req, res, next) => {
  try {
    const scout = await getScoutSummary(req.params.opponentSlug);
    if (!scout) {
      res.status(404).json({ error: 'Scout not found' });
      return;
    }
    res.json(scout);
  } catch (error) {
    next(error);
  }
});

app.post('/api/agent', async (req, res, next) => {
  try {
    const { prompt, context = {}, history = [] } = req.body || {};
    if (!prompt || typeof prompt !== 'string') {
      res.status(400).json({ error: 'prompt is required' });
      return;
    }

    const response = await answerCoachQuestion({ prompt, context, history });
    res.json(response);
  } catch (error) {
    next(error);
  }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: error.message || 'Unexpected server error' });
});

app.listen(port, () => {
  console.log(`Trojan agent API listening on ${port}`);
});
