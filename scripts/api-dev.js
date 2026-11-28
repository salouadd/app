import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import sessionHandler from '../api/session.js';
import checkInsHandler from '../api/check-ins.js';
import resultsHandler from '../api/results.js';
import progressHandler from '../api/progress.js';
import progressSummaryHandler from '../api/progress-summary.js';
import reportHandler from '../api/report.js';
import audienceHandler from '../api/audience.js';
import generateMissionHandler from '../api/generate-mission.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localEnv = path.join(root, '.env.local');
if (existsSync(localEnv)) process.loadEnvFile(localEnv);
if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  process.env.ORGANIZER_CODE = '123456789';
}

const routes = new Map([
  ['/api/session', sessionHandler],
  ['/api/check-ins', checkInsHandler],
  ['/api/results', resultsHandler],
  ['/api/progress', progressHandler],
  ['/api/progress-summary', progressSummaryHandler],
  ['/api/report', reportHandler],
  ['/api/audience', audienceHandler],
  ['/api/generate-mission', generateMissionHandler],
]);
const maximumBodyBytes = 256 * 1024;

function responseAdapter(response) {
  return {
    status(statusCode) {
      response.statusCode = statusCode;
      return this;
    },
    json(value) {
      response.setHeader('content-type', 'application/json; charset=utf-8');
      response.setHeader('cache-control', 'no-store');
      response.end(JSON.stringify(value));
    },
  };
}

async function readBody(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined;
  let text = '';
  for await (const chunk of request) {
    text += chunk;
    if (Buffer.byteLength(text) > maximumBodyBytes) {
      throw Object.assign(new Error('La requête est trop volumineuse.'), { status: 413 });
    }
  }
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw Object.assign(new Error('Le corps de la requête doit être un JSON valide.'), { status: 400 });
  }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  const handler = routes.get(url.pathname);
  if (!handler) {
    response.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify({ error: 'Route introuvable.' }));
    return;
  }
  try {
    request.body = await readBody(request);
    request.query = Object.fromEntries(url.searchParams.entries());
    await handler(request, responseAdapter(response));
  } catch (error) {
    if (error.status) {
      response.writeHead(error.status, { 'content-type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ error: error.message }));
      return;
    }
    console.error('Erreur du serveur de développement API.', error);
    if (!response.writableEnded) {
      response.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ error: 'Erreur interne du serveur.' }));
    }
  }
});

const port = Number(process.env.PORT || 3001);
server.listen(port, '0.0.0.0', () => {
  console.log(`API locale disponible sur le port ${port}. Configure .env.local pour la connecter à Supabase.`);
});

process.on('SIGINT', () => server.close());
process.on('SIGTERM', () => server.close());
