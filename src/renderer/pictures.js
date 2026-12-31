import { h, Component } from 'preact';

// The page may only load pictures through the app. Linear's need a key that the page never sees, and GitHub's come from its own picture servers.
const FROM = [[/^https:\/\/uploads\.linear\.app\//, 'linear-file', 'Linear'], [/^https:\/\/([\w-]+\.)*githubusercontent\.com\//, 'github-file', 'GitHub'], [/^https:\/\/github\.com\/user-attachments\/assets\//, 'github-file', 'GitHub']];
export const pictureFrom = url => FROM.find(f => f[0].test(url)) || null;

export class Picture extends Component {
  render({ url, alt, open, small, inLink, width, height }, { bad }) {
    const [, way, name] = pictureFrom(url);
    const pic = bad ? alt || `Picture in ${name}` : h('img', { src: `${way}?u=${encodeURIComponent(url)}`, alt: alt || `Picture from ${name}`, class: small ? 'gi' : null, width, height, loading: way === 'linear-file' ? 'lazy' : null, onError: () => this.setState({ bad: true }) });
    return inLink ? pic : h('a', { href: open || url, target: '_blank', rel: 'noopener', title: 'Open in the browser' }, pic);
  }
}
