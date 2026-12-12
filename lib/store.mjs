import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export class Store {
  constructor(path) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY, scenario TEXT NOT NULL, mode TEXT NOT NULL,
        started INTEGER NOT NULL, ended INTEGER, expires INTEGER NOT NULL,
        status TEXT NOT NULL, provider TEXT, review TEXT, reflection TEXT
      );
      CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT NOT NULL, time INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS login_time ON login_attempts(time);`);
    // Older restaurant sessions covered a small starter lesson, not a full visit.
    const columns = this.db.prepare('PRAGMA table_info(sessions)').all();
    if (!columns.some(column => column.name === 'stage')) this.db.exec("ALTER TABLE sessions ADD COLUMN stage TEXT NOT NULL DEFAULT 'general'");
    for (const [key, value] of [['learner','owner'], ['accent','es'], ['listening','es'], ['vocabulary','scenario']]) {
      if (!columns.some(column => column.name === key)) this.db.exec(`ALTER TABLE sessions ADD COLUMN ${key} TEXT NOT NULL DEFAULT '${value}'`);
    }
    this.db.exec('CREATE INDEX IF NOT EXISTS learner_history ON sessions(learner, started DESC)');
  }
  reserve(scenario, mode, minutes, limit, now = Date.now(), stage = 'general', learner = 'owner', { accent = 'es', listening = accent, vocabulary = 'scenario' } = {}) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const active = this.db.prepare("SELECT id FROM sessions WHERE status IN ('connecting','active') AND expires > ? AND learner=?").get(now,learner);
      if (active) throw Object.assign(new Error('A practice session is already open. End it before starting another.'), { status: 409 });
      const day = new Date(now).toISOString().slice(0, 10);
      const used = this.db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE started >= ? AND status != 'failed'").get(Date.parse(day));
      if (used.n >= limit) throw Object.assign(new Error('Your daily session limit has been reached. Come back tomorrow (UTC).'), { status: 429 });
      const id = randomUUID(), expires = now + Math.min(minutes + 2, 20) * 60_000;
      this.db.prepare('INSERT INTO sessions (id,scenario,mode,started,expires,status,stage,learner,accent,listening,vocabulary) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, scenario, mode, now, expires, 'connecting', stage, learner, accent, listening, vocabulary);
      this.db.exec('COMMIT');
      return this.get(id);
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  get(id) { return this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(id); }
  activate(id, provider) { this.db.prepare("UPDATE sessions SET status='active', provider=? WHERE id=?").run(provider, id); }
  fail(id) { this.db.prepare("UPDATE sessions SET status='failed', ended=? WHERE id=?").run(Date.now(), id); }
  finish(id) { this.db.prepare("UPDATE sessions SET status='ended', ended=COALESCE(ended,?) WHERE id=?").run(Date.now(), id); }
  saveReview(id, review, reflection) { this.db.prepare('UPDATE sessions SET review=?, reflection=? WHERE id=?').run(JSON.stringify(review), reflection, id); }
  list(limit = 100, learner = 'owner') { return this.db.prepare('SELECT id,scenario,stage,accent,listening,vocabulary,mode,started,ended,status,review,reflection FROM sessions WHERE learner=? AND status != \'failed\' ORDER BY started DESC LIMIT ?').all(learner,limit).map(s => ({ ...s, review: s.review ? JSON.parse(s.review) : null })); }
  active() { return this.db.prepare("SELECT * FROM sessions WHERE status IN ('active','connecting')").all(); }
  allowLogin(ip, now = Date.now()) { return this.allowAttempt(ip, now); }
  allowAttempt(ip, now = Date.now()) {
    this.db.prepare('DELETE FROM login_attempts WHERE time < ?').run(now - 900_000);
    const { n } = this.db.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip=?').get(ip);
    if (n >= 8) return false;
    this.db.prepare('INSERT INTO login_attempts VALUES (?,?)').run(ip, now);
    return true;
  }
  clearLogin(ip) { this.db.prepare('DELETE FROM login_attempts WHERE ip=?').run(ip); }
  close() { this.db.close(); }
}
