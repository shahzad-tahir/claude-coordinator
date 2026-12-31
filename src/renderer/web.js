import { h, Component } from 'preact';

// The place for Claude's own page. The page is a native view that lies on top of the window, so it follows this box and hides while a dialog is open.
export class Web extends Component {
  componentDidMount() {
    this.move = () => { this.end = performance.now() + 700; this.tick ||= requestAnimationFrame(() => this.follow()); };
    this.seen = new ResizeObserver(this.move);
    this.seen.observe(this.base);
    for (const e of ['resize', 'scroll', 'animationend', 'transitionend']) window.addEventListener(e, this.move, true);
    this.move();
  }
  componentDidUpdate(old) { if (old.url !== this.props.url || old.off !== this.props.off) this.last = null; this.move(); }
  componentWillUnmount() {
    this.seen.disconnect(); cancelAnimationFrame(this.tick); this.tick = -1;
    for (const e of ['resize', 'scroll', 'animationend', 'transitionend']) window.removeEventListener(e, this.move, true);
    this.props.call('ui.web', { rect: null }).catch(() => {});
  }
  follow() {
    this.tick = null;
    const { url, off, call, fail } = this.props, b = this.base.getBoundingClientRect();
    const rect = off || b.width < 40 || b.height < 40 ? null : { x: b.x, y: b.y, width: b.width, height: b.height }, key = JSON.stringify([url, rect]);
    if (key !== this.last) { this.last = key; call('ui.web', { url, rect }).catch(e => fail(e.message)); }
    if (performance.now() < this.end) this.tick = requestAnimationFrame(() => this.follow());
  }
  render({ web }) {
    return h('div', { style: 'flex:1;min-height:0;min-width:0;border-radius:10px;background:var(--soft);display:grid;place-content:center;justify-items:center;gap:10px;padding:20px;text-align:center;color:var(--mute)' },
      web?.state === 'error' ? [h('span', { role: 'alert' }, web.error), h('button', { type: 'button', class: 'b p', onClick: this.props.again }, 'Try again')] : h('span', null, this.props.off ? '' : 'Opening Claude'));
  }
}
