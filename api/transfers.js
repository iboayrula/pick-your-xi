// /api/transfers: the "Who should Arsenal sign?" cards.
//
// Fans
//   GET  /api/transfers                 -> the cards + what % of Gooners would sign each player
//        (headers x-fan-name + x-fan-token: also this fan's own Sign/Pass votes)
//   GET  /api/transfers?photo=ID&v=N    -> one player's photo (cached, so it loads fast)
//   POST /api/transfers {username, token, playerId, sign}   -> saves a Sign him (true) / Pass (false) vote
//
// Admin (header x-admin-password, the same password as the Match points tab)
//   POST {action: 'list'}                                    -> every card, hidden ones too, with vote counts
//   POST {action: 'save', player: {id?, name, club, ...}}    -> adds a new card, or edits one
//   POST {action: 'photo', id, dataUrl}                      -> sets a card's photo (already shrunk on the phone)
//   POST {action: 'heat' | 'status' | 'hide', id, ...}      -> one-tap changes
import crypto from 'node:crypto';
import { db, hash, eqText } from './_db.js';

const HEATS = ['Hot', 'Dream', 'Talks', 'Interest', 'Cooling'];
const STATUSES = ['rumour', 'done', 'gone'];
const POSITIONS = ['GK', 'DEF', 'MID', 'LW', 'RW', 'ST', ''];
const WINDOW = { name: 'January window 2027', closes: '2027-02-01T23:00:00Z' };
const NEW_FOR = 4 * 24 * 3600 * 1000;   // a card shows the NEW ribbon for 4 days
const FIELDS = 'id,name,club,pos,nat,age,heat,status,gone_club,line,rumour,stats,photo_v,hidden,created_at';

function isAdmin(req) {
  const want = process.env.ADMIN_PASSWORD || '';
  const got = String(req.headers['x-admin-password'] || '');
  if (!want || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

// Who is this fan? Same check as saving match picks: the phone's secret token must match the name.
async function fanId(username, token) {
  if (!username || !token) return null;
  const found = await db(`fans?username=${eqText(username)}&select=id,token_hash`);
  if (!found.length || found[0].token_hash !== hash(String(token))) return null;
  return found[0].id;
}

// Fans who haven't picked a Prophet name vote with their phone's random id (the same "rp-vid" the match game uses).
const validVid = v => /^[a-f0-9]{16,32}$/.test(String(v || ''));
const headerName = v => { try { return decodeURIComponent(String(v || '')); } catch (e) { return String(v || ''); } };
const missingTable = e => e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message || ''));
async function anonVotes(query) {
  try { return await db(`transfer_anon_votes?${query}`); }
  catch (e) { if (missingTable(e)) return []; throw e; }   // before supabase-step7.sql: no anonymous votes yet
}

// Turns database rows into cards, with vote counts and a photo address.
async function cards({ includeHidden = false } = {}) {
  // Card order is set by dragging in the admin. Cards nobody has placed yet (new ones) go on top, newest first.
  const base = `transfer_players?select=${FIELDS}${includeHidden ? '' : '&hidden=eq.false'}`;
  let players;
  try { players = await db(`${base}&order=sort_order.asc.nullsfirst,created_at.desc`); }
  catch (e) { if (!/sort_order/.test(e.message || '') && e.code !== '42703') throw e; players = await db(`${base}&order=created_at.asc`); }   // before supabase-step8.sql
  const votes = players.length ? [...await db('transfer_votes?select=player_id,sign&limit=200000'), ...await anonVotes('select=player_id,sign&limit=200000')] : [];
  const count = new Map();
  for (const v of votes) {
    const c = count.get(v.player_id) || { signs: 0, votes: 0 };
    c.votes += 1; if (v.sign) c.signs += 1;
    count.set(v.player_id, c);
  }
  return players.map(p => {
    const c = count.get(p.id) || { signs: 0, votes: 0 };
    return {
      id: p.id, name: p.name, club: p.club, pos: p.pos, nat: p.nat, age: p.age, heat: p.heat,
      status: p.status, goneClub: p.gone_club, line: p.line, rumour: p.rumour, stats: p.stats || {},
      photo: p.photo_v ? `/api/transfers?photo=${p.id}&v=${p.photo_v}` : null,
      isNew: Date.now() - Date.parse(p.created_at) < NEW_FOR,
      hidden: p.hidden, signs: c.signs, votes: c.votes,
      pct: c.votes ? Math.round(100 * c.signs / c.votes) : null,
    };
  });
}

// "data:image/webp;base64,...." -> {type, bytes}
function parseImage(dataUrl) {
  const m = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const bytes = Buffer.from(m[2], 'base64');
  return bytes.length && bytes.length <= 600 * 1024 ? { type: m[1], bytes } : null;
}

const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

async function adminAction(b, res) {
  const id = Number(b.id);
  const patch = async fields => {
    await db(`transfer_players?id=eq.${id}`, { method: 'PATCH', prefer: 'return=minimal', body: { ...fields, updated_at: new Date().toISOString() } });
  };
  switch (b.action) {
    case 'list': {
      // Who voted: Prophet names for fans who have one, a count for phones without a name
      const players = await cards({ includeHidden: true });
      const named = await db('transfer_votes?select=fan_id,player_id,sign,updated_at&order=updated_at.desc&limit=200000');
      const anon = await anonVotes('select=vid,player_id,sign&limit=200000');
      const ids = [...new Set(named.map(v => v.fan_id))];
      const names = new Map();
      for (let k = 0; k < ids.length; k += 150) {
        for (const f of await db(`fans?id=in.(${ids.slice(k, k + 150).join(',')})&select=id,username`)) names.set(f.id, f.username);
      }
      for (const p of players) {
        const mineNamed = named.filter(v => v.player_id === p.id);
        p.signedBy = mineNamed.filter(v => v.sign).map(v => names.get(v.fan_id) || '?');
        p.passedBy = mineNamed.filter(v => !v.sign).map(v => names.get(v.fan_id) || '?');
        const a = anon.filter(v => v.player_id === p.id);
        p.anonSigns = a.filter(v => v.sign).length; p.anonPasses = a.length - p.anonSigns;
      }
      const totals = { named: ids.length, anon: new Set(anon.map(v => v.vid)).size };
      return res.status(200).json({ window: WINDOW, players, totals });
    }
    case 'save': {
      const p = b.player || {};
      const row = {
        name: text(p.name, 40), club: text(p.club, 40), pos: POSITIONS.includes(p.pos) ? p.pos : '',
        nat: text(p.nat, 3).toUpperCase(), age: Number.isInteger(Number(p.age)) && Number(p.age) > 14 && Number(p.age) < 45 ? Number(p.age) : null,
        heat: HEATS.includes(p.heat) ? p.heat : 'Interest', line: text(p.line, 90), rumour: text(p.rumour, 180),
      };
      if (p.stats && typeof p.stats === 'object') {
        const s = {}; for (const k of ['goals', 'assists', 'apps']) if (p.stats[k] !== '' && p.stats[k] != null && Number.isFinite(Number(p.stats[k]))) s[k] = Math.max(0, Math.round(Number(p.stats[k])));
        // Optional radar: six numbers 0-100, saved only when all six are filled in
        const r = Array.isArray(p.stats.radar) ? p.stats.radar.map(v => (v === '' || v == null ? NaN : Number(v))) : [];
        if (r.length === 6 && r.every(Number.isFinite)) s.radar = r.map(v => Math.min(100, Math.max(0, Math.round(v))));
        row.stats = s;
      }
      if (row.name.length < 2) return res.status(400).json({ error: 'Type the player’s name.' });
      if (p.id) { await db(`transfer_players?id=eq.${Number(p.id)}`, { method: 'PATCH', prefer: 'return=minimal', body: { ...row, updated_at: new Date().toISOString() } }); return res.status(200).json({ ok: true, id: Number(p.id) }); }
      const made = await db('transfer_players?select=id', { method: 'POST', prefer: 'return=representation', body: row });
      return res.status(200).json({ ok: true, id: made[0].id });
    }
    case 'photo': {
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Unknown player.' });
      const img = parseImage(b.dataUrl);
      if (!img) return res.status(400).json({ error: 'That photo could not be used. Try another one (under 600 KB after shrinking).' });
      await patch({ photo: `data:${img.type};base64,${img.bytes.toString('base64')}`, photo_v: Date.now() });
      return res.status(200).json({ ok: true });
    }
    case 'heat':
      if (!HEATS.includes(b.heat)) return res.status(400).json({ error: 'Unknown heat.' });
      await patch({ heat: b.heat }); return res.status(200).json({ ok: true });
    case 'status':
      if (!STATUSES.includes(b.status)) return res.status(400).json({ error: 'Unknown status.' });
      await patch({ status: b.status, gone_club: b.status === 'gone' ? text(b.goneClub, 40) : '' }); return res.status(200).json({ ok: true });
    case 'hide':
      await patch({ hidden: !!b.hidden }); return res.status(200).json({ ok: true });
    case 'order': {
      const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter(Number.isInteger) : [];
      if (!ids.length || ids.length > 200) return res.status(400).json({ error: 'Nothing to reorder.' });
      try {
        await Promise.all(ids.map((pid, k) => db(`transfer_players?id=eq.${pid}`, { method: 'PATCH', prefer: 'return=minimal', body: { sort_order: k + 1 } })));
      } catch (e) {
        if (/sort_order/.test(e.message || '') || e.code === 'PGRST204' || e.code === '42703') return res.status(503).json({ error: 'Card order is not set up yet: run supabase-step8.sql in Supabase.' });
        throw e;
      }
      return res.status(200).json({ ok: true });
    }
    default:
      return res.status(400).json({ error: 'Unknown action.' });
  }
}

export default async function handler(req, res) {
  try {
    // A player's photo: cached by phones and Vercel, a new upload gets a new address (v=...)
    if (req.method === 'GET' && req.query.photo) {
      const rows = await db(`transfer_players?id=eq.${Number(req.query.photo)}&select=photo`);
      const img = rows[0] && parseImage(rows[0].photo);
      if (!img) return res.status(404).end();
      res.setHeader('Content-Type', img.type);
      res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
      return res.status(200).send(img.bytes);
    }

    res.setHeader('Cache-Control', 'no-store');
    const b = req.body || {};

    if (req.method === 'POST' && b.action) {
      if (!isAdmin(req)) return res.status(401).json({ error: 'Wrong admin password.' });
      return await adminAction(b, res);
    }

    if (req.method === 'GET') {
      const players = (await cards()).map(({ hidden, ...p }) => p);
      let mine = {};
      const name = headerName(req.headers['x-fan-name']), vid = String(req.headers['x-vid'] || '');
      const id = await fanId(name, String(req.headers['x-fan-token'] || ''));
      // votes made on this phone before and after picking a name both count as "mine"
      if (validVid(vid)) for (const r of await anonVotes(`vid=eq.${vid}&select=player_id,sign`)) mine[r.player_id] = r.sign;
      if (id) for (const r of await db(`transfer_votes?fan_id=eq.${id}&select=player_id,sign`)) mine[r.player_id] = r.sign;
      return res.status(200).json({ window: WINDOW, players, mine, me: id ? name : null });
    }

    if (req.method === 'POST') {
      if (Date.now() > Date.parse(WINDOW.closes)) return res.status(403).json({ error: 'The window has closed, so voting is over.' });
      const id = await fanId(String(b.username || ''), String(b.token || ''));
      const vid = validVid(b.vid) ? String(b.vid) : '';
      if (!id && !vid) return res.status(401).json({ error: 'Please choose your Prophet name first.', needName: true });
      const pid = Number(b.playerId);
      const [p] = await db(`transfer_players?id=eq.${pid}&select=id,status,hidden`);
      if (!p || p.hidden) return res.status(404).json({ error: 'That player is no longer on the cards.' });
      if (p.status !== 'rumour') return res.status(409).json({ error: 'Voting on this player has closed.' });
      const now = new Date().toISOString();
      if (id) {
        await db('transfer_votes?on_conflict=fan_id,player_id', {
          method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
          body: { fan_id: id, player_id: pid, sign: !!b.sign, updated_at: now },
        });
        // a vote this phone made before it had a name now lives under the name: don't count it twice
        if (vid) await db(`transfer_anon_votes?vid=eq.${vid}&player_id=eq.${pid}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
      } else {
        try {
          await db('transfer_anon_votes?on_conflict=vid,player_id', {
            method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
            body: { vid, player_id: pid, sign: !!b.sign, updated_at: now },
          });
        } catch (e) {
          if (missingTable(e)) return res.status(401).json({ error: 'Please choose your Prophet name first.', needName: true });
          throw e;
        }
      }
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Use GET or POST' });
  } catch (e) {
    console.error('transfers', e.message);
    if (/transfer_players|transfer_votes/.test(e.message || '') || e.code === '42P01' || e.code === 'PGRST205')
      return res.status(503).json({ error: 'Transfer cards are not set up yet (run supabase-step6.sql).' });
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}
