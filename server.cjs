const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const directory = process.env.WAGE_LEDGER_DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(directory, { recursive: true });
const db = new DatabaseSync(path.join(directory, 'ledger.sqlite'));
db.exec(`
  CREATE TABLE IF NOT EXISTS terms (id INTEGER PRIMARY KEY, rate INTEGER NOT NULL, payday TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS entries (
    id TEXT PRIMARY KEY, date TEXT NOT NULL, type INTEGER NOT NULL, amount INTEGER NOT NULL,
    status TEXT NOT NULL, author TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_workday ON entries(date) WHERE type = 0;
  INSERT OR IGNORE INTO terms VALUES (1, 70000, 'Saturday');
`);
const sessions = new Map();
const html = fs.readFileSync(path.join(__dirname, 'index.html'));
const credentials = { worker: 'worker-demo', contractor: 'contractor-demo' };

function reply(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function getLedger() {
  const terms = db.prepare('SELECT rate, payday FROM terms WHERE id=1').get();
  const entries = db.prepare('SELECT * FROM entries ORDER BY rowid').all();
  return { rate: terms.rate / 100, payday: terms.payday, entries: entries.map(e => ({ ...e, amount: e.amount / 100 })) };
}

async function readBody(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) throw new Error('Request too large.');
  }
  return JSON.parse(body);
}

function validMoney(value, maximum) {
  return typeof value === 'number' && Number.isFinite(value) && value >= .01 && value <= maximum;
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(html);
    }
    if (req.method === 'POST' && req.url === '/api/login') {
      const { role, password } = await readBody(req);
      if (!Object.hasOwn(credentials, role) || credentials[role] !== password) {
        return reply(res, 401, { error: 'Incorrect demo credentials.' });
      }
      const token = randomUUID();
      sessions.set(token, role);
      return reply(res, 200, { token, role });
    }
    const token = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : '';
    const role = sessions.get(token);
    if (!role) return reply(res, 401, { error: 'Sign in to continue.' });
    if (req.method === 'GET' && req.url === '/api/ledger') return reply(res, 200, getLedger());
    if (req.method === 'POST' && req.url === '/api/logout') {
      sessions.delete(token);
      return reply(res, 200, {});
    }
    if (req.method !== 'POST') return reply(res, 404, { error: 'Route unavailable.' });
    const body = await readBody(req);
    if (req.url === '/api/entry') {
      const { type, date, amount } = body;
      const parsed = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date) : null;
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      if (!parsed || !Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0,10) !== date || date > today ||
          ![0,1,2].includes(type) || (type === 0 && role !== 'worker') ||
          (type !== 0 && !validMoney(amount, 10000000))) {
        return reply(res, 400, { error: 'Enter a valid date, entry type, and amount.' });
      }
      if (type === 0 && db.prepare('SELECT 1 FROM entries WHERE date=? AND type=0').get(date)) {
        return reply(res, 409, { error: 'This work day is already recorded.' });
      }
      const paise = type === 0 ? db.prepare('SELECT rate FROM terms WHERE id=1').get().rate : Math.round(amount * 100);
      db.prepare('INSERT INTO entries VALUES (?,?,?,?,?,?)').run(randomUUID(), date, type, paise, 'pending', role);
    } else if (req.url === '/api/terms') {
      if (role !== 'contractor') return reply(res, 403, { error: 'Only the contractor can set job terms.' });
      const payday = typeof body.payday === 'string' ? body.payday.trim() : '';
      if (!validMoney(body.rate, 1000000) || !payday || payday.length > 60) {
        return reply(res, 400, { error: 'Enter a valid rate and payday.' });
      }
      db.prepare('UPDATE terms SET rate=?, payday=? WHERE id=1').run(Math.round(body.rate*100), payday);
    } else if (req.url === '/api/review') {
      if (typeof body.id !== 'string' || !['confirmed','disputed'].includes(body.status)) {
        return reply(res, 400, { error: 'Invalid review.' });
      }
      const result = db.prepare("UPDATE entries SET status=? WHERE id=? AND status='pending' AND author<>?")
        .run(body.status, body.id, role);
      if (!result.changes) return reply(res, 409, { error: 'That entry is no longer available to review.' });
    } else {
      return reply(res, 404, { error: 'Route unavailable.' });
    }
    return reply(res, 200, getLedger());
  } catch (error) {
    if (error instanceof SyntaxError || error.message === 'Request too large.') return reply(res, 400, { error: 'Invalid request.' });
    console.error(error);
    return reply(res, 500, { error: 'Could not save the change. Please try again.' });
  }
});

const port = Number(process.env.WAGE_LEDGER_PORT || 8765);
server.listen(port, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + server.address().port;
  console.log('Wage Ledger is running at ' + url);
  if (process.argv.includes('--open')) {
    const { execFile } = require('node:child_process');
    execFile('explorer.exe', [url], () => {});
  }
});


