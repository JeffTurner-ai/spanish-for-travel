import { randomBytes, randomUUID } from 'node:crypto';
import { sign } from './auth.mjs';

const day = 86400000;
export const guestAge = 90 * day;
const random = () => randomBytes(32).toString('base64url');

export function learners(db, secret) {
  db.exec(`CREATE TABLE IF NOT EXISTS learners (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, preferences TEXT NOT NULL DEFAULT '{}',
    disabled INTEGER DEFAULT 0, joined INTEGER, invite TEXT UNIQUE, expires INTEGER);
    INSERT OR IGNORE INTO learners(id,name,joined) VALUES('owner','Owner',1);
    CREATE TABLE IF NOT EXISTS devices (hash TEXT PRIMARY KEY, learner TEXT NOT NULL, expires INTEGER NOT NULL);`);
  const get = id => db.prepare('SELECT id,name,preferences FROM learners WHERE id=? AND disabled=0').get(id);
  return {
    get,
    list() {
      return db.prepare("SELECT id,name,disabled,joined,expires FROM learners WHERE id!='owner' ORDER BY rowid DESC").all();
    },
    invite(name, id) {
      const code = random(), expires = Date.now() + 7 * day;
      if (!id) {
        id = randomUUID();
        db.prepare('INSERT INTO learners(id,name) VALUES(?,?)').run(id, name);
      }
      if (id === 'owner' || !get(id)) return null;
      db.prepare('UPDATE learners SET invite=?, expires=? WHERE id=?').run(sign(code, secret), expires, id);
      return code;
    },
    join(code) {
      const now = Date.now();
      const account = db.prepare(`UPDATE learners SET invite=NULL,expires=NULL,joined=COALESCE(joined,?)
        WHERE invite=? AND expires>? AND disabled=0 AND id!='owner' RETURNING id`).get(now, sign(code, secret), now);
      if (!account) return null;
      const token = 'guest_' + random();
      db.prepare('DELETE FROM devices WHERE expires<=?').run(now);
      db.prepare('INSERT INTO devices VALUES(?,?,?)').run(sign(token, secret), account.id, now + guestAge);
      return token;
    },
    device(token, renew = false) {
      const now = Date.now(), hash = sign(token, secret);
      if (renew) {
        return db.prepare('UPDATE devices SET expires=? WHERE hash=? AND expires>? RETURNING learner')
          .get(now + guestAge, hash, now)?.learner;
      }
      return db.prepare('SELECT learner FROM devices WHERE hash=? AND expires>?').get(hash, now)?.learner;
    },
    logout(token) { db.prepare('DELETE FROM devices WHERE hash=?').run(sign(token,secret)); },
    disable(id, disabled) {
      if (id === 'owner') return;
      db.prepare('UPDATE learners SET disabled=?,invite=NULL,expires=NULL WHERE id=?').run(Number(disabled), id);
      db.prepare('DELETE FROM devices WHERE learner=?').run(id);
    },
    save(id, prefs) { db.prepare('UPDATE learners SET preferences=? WHERE id=?').run(JSON.stringify(prefs),id); }
  };
}
