import http from 'node:http';
import path from 'node:path';
import { createApp } from './src/api.js';

const dataDir = path.resolve(process.env.DATA_DIR || './data');
const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '0.0.0.0';

// FINITE_NOW=2026-12-15T18:05:00-05:00 starts the clock at that instant (for trying deliveries).
const offset = process.env.FINITE_NOW ? Date.parse(process.env.FINITE_NOW) - Date.now() : 0;
const now = () => new Date(Date.now() + offset);

const app = createApp({
  dataDir, now,
  allowPrivateFetch: process.env.FINITE_ALLOW_PRIVATE_FETCH === '1',
  // Anyone can make an account and add friends by username. Set FINITE_INVITE_ONLY=1 for a private Finite.
  openSignup: process.env.FINITE_INVITE_ONLY !== '1',
  downloadURL: process.env.FINITE_DOWNLOAD_URL || null,
  // FINITE_NO_DELIVERIES=1: test mode, posts show right away instead of on the hour.
  instantDelivery: process.env.FINITE_NO_DELIVERIES === '1',
});
const server = http.createServer((req, res) => app.handle(req, res));
server.listen(port, host, () => {
  console.log(`Finite on http://localhost:${port}  (data: ${dataDir}${offset ? `, clock: ${now().toISOString()}` : ''}${process.env.FINITE_NO_DELIVERIES === '1' ? ', no deliveries: posts show right away' : ''})`);
});

const fetchSources = () => app.fetchAllSources().catch((e) => console.error('source fetch', e));
setTimeout(fetchSources, 5_000);
setInterval(fetchSources, 30 * 60_000).unref();
setInterval(() => app.cleanup(), 6 * 3600_000).unref();

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(); app.close(); process.exit(0); });
