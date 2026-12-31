import { h, render, Component } from 'preact';
import Menu from './screens/menu.tpl.html';
import { count, v } from './view/base.js';

const bridge = window.coordinator;

class MenuBar extends Component {
  componentDidMount() {
    const take = d => this.setState({ d });
    bridge.on((event, x) => event === 'data' && take(x));
    bridge.call('ui.ready').then(d => d && take(d), e => this.setState({ note: e.message }));
  }
  componentDidUpdate() { const x = document.querySelector('.menu'); if (x) bridge.call('ui.menuSize', { height: [...x.children].reduce((n, c) => n + c.offsetHeight, 0) }).catch(() => {}); }

  async answer(q, option) {
    this.setState({ busy: q.id, note: '' });
    try {
      const r = await bridge.call('answer', { id: q.id, option });
      if (r.needs === 'claude') await bridge.call('ui.openClaude', { url: r.link }); else if (r.needs) bridge.call('ui.show', { question: q.id, thread: r.needs === 'project' }); else this.setState({ note: `Sent to ${q.ticket}.` });
    } catch (e) { this.setState({ note: e.message }); }
    this.setState({ busy: null });
  }

  render(_, { d, busy, note }) {
    if (!d) return h('div', { style: 'padding:24px;text-align:center' }, note || 'Starting');
    const Q = d.questions, all = Q.length + d.reviews.length + d.comments.length, show = x => () => bridge.call('ui.show', x), working = d.chats.filter(c => c.state !== 'idle').slice(0, 4);
    return h(Menu, {
      theme: d.settings.dark ? 'dk' : 'lt', head: all ? `${count(all, 'thing')} ${all === 1 ? 'needs' : 'need'} you` : 'Nothing needs you', open: show({ screen: 'needs' }), note,
      // Two answers fit here. A choice with more than that, or with a merge in it, opens in the app.
      items: Q.slice(0, 4).map(q => ({ key: q.id, t: q.ticket, k: q.kind, q: q.source === 'live' && q.kind === 'Permission' ? q.q : q.short, code: q.code ? q.code.slice(0, 600) : '', busy: busy === q.id, more: show({ question: q.id }),
        opts: q.multi || q.plan ? [] : q.opts.map((o, i) => ({ l: o.l, c: o.c, cls: o.rec ? 'b p' : 'b', go: () => this.answer(q, i) })).filter((_o, i) => !['merge', 'always'].includes(q.opts[i].act)).slice(0, 2) })),
      empty: Q.length ? '' : 'Every question is answered.', rn: `${count(d.reviews.length, 'PR')} to review`, cn: `${count(d.comments.length, 'comment')} to answer`, reviews: show({ screen: 'reviews' }), comments: show({ screen: 'comments' }),
      live: working.length ? working.map(c => ({ id: c.ticket, c: v(c.state === 'waiting' ? 'gold' : 'act'), t: c.state === 'waiting' ? 'waits for you' : c.plan.length ? `is on step ${Math.min(c.plan.filter(p => p.k === 'completed').length + 1, c.plan.length)} of ${c.plan.length}` : c.recent.length ? c.recent[c.recent.length - 1].t : 'is working' })) : null,
    });
  }
}

render(h(MenuBar), document.getElementById('app'));
