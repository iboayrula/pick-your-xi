// Shared helpers for the backend. Files starting with "_" are not public endpoints.
import crypto from 'node:crypto';

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SECRET_KEY;

// Talk to the Supabase database through its REST API.
export async function db(path, { method = 'GET', body, prefer } = {}) {
  if (!URL || !KEY) throw new Error('Database keys are missing in Vercel settings');
  const headers = { apikey: KEY, 'Content-Type': 'application/json' };
  if (KEY.startsWith('ey')) headers.Authorization = `Bearer ${KEY}`; // older style keys also need this
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${URL}/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new Error((data && (data.message || data.hint)) || `Database error ${res.status}`);
    err.status = res.status; err.code = data && data.code;
    throw err;
  }
  return data;
}

// The current round (match, squad, lock time) comes from the app's own data.json.
export async function currentRound(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const res = await fetch(`https://${host}/data.json`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Could not load the current match');
  const data = await res.json();
  const lock = Date.parse(data.match.kickoff) - 75 * 60 * 1000;
  return { ...data, lock };
}

export const hash = token => crypto.createHash('sha256').update(token).digest('hex');
export const newToken = () => crypto.randomBytes(24).toString('hex');

// Prophet names: any language, 2–20 characters, spaces allowed. Not case-sensitive for uniqueness
// (the database has a unique index on lower(username)). Returns {name} or {error}.
const RESERVED = /admin|azmm|arsenalizmm|redprophet|moderator|official/i;
export function cleanName(raw) {
  const name = String(raw || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const len = [...name].length;
  if (len < 2 || len > 20) return { error: 'Use 2–20 characters.' };
  if (/\p{C}/u.test(name) || /[<>]/.test(name)) return { error: 'That name has characters we can’t show. Try another one.' };
  if (RESERVED.test(name.replace(/[\s_.\-]/g, ''))) return { error: 'That name is reserved. Try another one.' };
  return { name };
}

// "Equals" filter for any text. For eq the database takes everything after "eq." literally,
// so the name only needs URL-encoding (no quotes: those would become part of the name).
export const eqText = v => 'eq.' + encodeURIComponent(String(v));
