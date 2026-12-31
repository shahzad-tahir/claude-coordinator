// Decides what is worth a notification. Each thing is announced once, and the first look at a source announces nothing.
export const KINDS = [['questions', 'Questions and permissions'], ['problems', 'Failed checks and conflicts'], ['people', 'Review requests and comments'], ['finished', 'Verified work']];

export function alertsIn(d) {
  const out = [];
  const add = (kind, source, id, title, body, more = {}) => out.push({ kind, source, id, title, body, ...more });
  for (const q of d.questions) {
    if (/^gh:(conflict|checks)/.test(q.id)) add('problems', 'github', q.id, q.id.startsWith('gh:conflict') ? `${q.ticket} has a conflict` : `Checks failed on ${q.ticket}`, q.ctx, { show: { question: q.id } });
    else add('questions', q.source === 'live' ? 'live' : q.source === 'github' ? 'github' : 'claude', q.id, `${q.ticket || 'A chat'} needs you`, q.source === 'live' && q.kind === 'Permission' ? `${q.q}: ${q.short}` : q.q,
      { show: { question: q.id }, answers: q.multi ? [] : q.opts.map((o, option) => ({ option, label: o.l, act: o.act })).filter(o => !['merge', 'reviewer', 'always', 'project', 'claude', 'dismiss', 'edits', 'manual', 'plan'].includes(o.act)).slice(0, 2) });
  }
  for (const p of d.reviews) add('people', 'github', `review:${p.key}`, `${p.by} asks for your review`, `${p.key}: ${p.title}`, { show: { screen: 'reviews' } });
  for (const c of d.comments) add('people', 'linear', `comment:${c.id}:${c.last}`, `${c.author} wrote on ${c.ticket}`, c.short, { show: { screen: 'comments' } });
  for (const t of d.tickets) if (t.evidence?.verification) { const x = t.evidence.verification; const bad = x.rows.filter(r => !r.ok).length; add('finished', 'live', `proof:${t.id}:${x.at}`, bad ? `${t.id}: ${bad} ${bad === 1 ? 'check' : 'checks'} did not pass` : `${t.id} is verified`, x.shots.length ? 'The screenshots are ready.' : `${x.rows.length} checks, with their results.`, { show: { screen: 'ticket', ticket: t.id } }); }
  return out;
}

export class Alerts {
  constructor(store, show) { this.store = store; this.show = show; this.ready = new Set(); this.seen = new Set(store.get('announced') || []); }

  take(d) {
    const fresh = [], first = [];
    for (const a of alertsIn(d)) {
      if (this.seen.has(a.id)) continue;
      const on = a.source === 'live' || this.ready.has(a.source);
      if (!on && d.status[a.source]?.state !== 'ok') continue;
      this.seen.add(a.id);
      (on ? fresh : first).push(a);
    }
    for (const s of ['github', 'linear', 'claude']) if (d.status[s].state === 'ok') this.ready.add(s);
    if (fresh.length || first.length) this.store.set('announced', [...this.seen].slice(-600));
    const off = this.store.get('quiet') || {};
    for (const a of fresh) if (!off[a.kind]) this.show(a);
  }
}
