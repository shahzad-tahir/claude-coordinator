// Icons, colours and words that every screen shares.
export const D = {
  ok: 'M3.5 8.4l3 3 6-6.6', now: 'M5.8 8a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0zM7.4 8h1.2', you: 'M8 3.4v5.4M8 12.4v.1',
  oth: 'M8 7.6a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6zM3.6 13c.6-2.2 2.2-3.2 4.4-3.2s3.8 1 4.4 3.2', bad: 'M4.5 4.5l7 7M11.5 4.5l-7 7', wait: 'M8 8',
  ask: 'M6 6.2a2 2 0 1 1 2.9 1.8c-.6.3-.9.7-.9 1.4M8 12v.1', pen: 'M3 13l.6-2.8L10.8 3l2.2 2.2-7.2 7.2z',
  pr: 'M4.5 5.5v5M4.5 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM4.5 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM11.5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM11.5 10.5V6.5a2 2 0 0 0-2-2H8',
  term: 'M3 4.5l3.5 3.5L3 11.5M8.5 12H13', clock: 'M8 13.8A5.8 5.8 0 1 0 8 2.2a5.8 5.8 0 0 0 0 11.6zM8 5v3.2l2 1.3', msg: 'M2.5 3h11v8h-6l-3 2.5V11h-2z',
  lock: 'M3.5 7h9v6.5h-9zM5.5 7V5a2.5 2.5 0 0 1 5 0v2',
  img: 'M2.5 3h11v10h-11zM2.5 10.5l3-3 2.5 2.5 2-2 3.5 3.5M10.5 6v.1', csv: 'M2.5 3h11v10h-11zM2.5 6.3h11M2.5 9.6h11M6.5 3v10', file: 'M4 2.5h5l3 3v8H4zM9 2.5v3h3',
};
export const v = n => `var(--${n})`;
export const ST = { done: ['oks', 'ok', 'ok', 'Done'], now: ['acts', 'act', 'now', 'Running'], you: ['yous', 'you', 'you', 'Needs you'], oth: ['vios', 'vio', 'oth', 'With someone else'], bad: ['bads', 'bad', 'bad', 'Blocked'], wait: ['', 'mute', 'wait', 'Not yet'] };
export const st = k => { const a = ST[k] || ST.wait; return { bg: a[0] ? v(a[0]) : 'transparent', bd: k === 'wait' ? v('rim') : v(a[1]), c: v(a[1]), d: D[a[2]], word: a[3], rn: k === 'now' ? 'run' : '', tc: v(a[1]) }; };
export const STATIONS = ['Started', 'PR open', 'Checks', 'Bot review', 'Human review', 'Merged', 'Verified'];
export const WHAT = ['Someone picked up the ticket and made a branch.', 'The change is up on GitHub as a pull request.', 'Automatic tests and build checks on the PR.', 'Your review bot reads the change, if you set one up.', 'A person reviews and approves. The bot never counts here.', 'The change goes into the main branch.', 'Someone confirms it works on the live site.'];

export function linearColor(name, type) {
  if (/verify|qa/i.test(name)) return ['teals', 'teal'];
  if (/review/i.test(name)) return ['acts', 'act'];
  if (/deploy|release/i.test(name)) return ['vios', 'vio'];
  return { started: ['yous', 'you'], completed: ['oks', 'ok'], canceled: ['soft', 'mute'] }[type] || ['soft', 'gry'];
}

export const PR_TAG = p => (p.state === 'MERGED' ? ['Merged', 'vios', 'vio', 'Merged'] : p.approved.length ? ['Approved', 'teals', 'teal', 'A person approved it'] : p.changes.length ? ['Changes asked', 'yous', 'you', 'A person asked for changes'] : p.bot ? [p.bot.passed ? 'Bot signed off' : 'Bot wants a person', p.bot.passed ? 'acts' : 'yous', p.bot.passed ? 'act' : 'you', 'No person has approved it yet.'] : p.draft ? ['Draft', 'soft', 'mute', 'Still a draft'] : ['Open', 'oks', 'ok', 'Open on GitHub, no review yet']);

export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const initials = n => (n === 'You' ? 'Me' : /bot/i.test(n) ? 'Bot' : n.split(/[ -]/).map(x => x[0]).join('').slice(0, 2).toUpperCase());
export const line = i => (i ? '1px solid var(--line)' : '0');

const day = d => new Date(d).toDateString();
export const clock = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export function when(t) {
  if (!t) return '';
  const d = new Date(t), now = new Date();
  if (day(d) === day(now)) return clock(d);
  if (day(d) === day(now - 864e5)) return `yesterday ${clock(d)}`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}
export function ago(t) {
  const m = Math.round((Date.now() - new Date(t)) / 6e4);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${count(Math.round(m / 60), 'hour')} ago` : `${count(Math.round(m / 1440), 'day')} ago`;
}
