// Keep the event vocabulary finite. Do not send link text, clipboard contents,
// search terms, or full target URLs.
type Data = Record<string, string>;
export function track(name: string, data: Data = {}) {
  const { umami } = window as Window & {umami?: {track: (name:string, data:Data) => Promise<unknown> | void}};
  try {
    const sent = umami?.track(name, data);
    if (sent) void sent.catch(() => {});
  } catch { /* The site works even when the analytics host is blocked. */ }
}

const base = import.meta.env.BASE_URL.replace(/\/+$/, '');
function pathOf(pathname: string) {
  const path = base && pathname.startsWith(base + '/') ? pathname.slice(base.length) : pathname;
  return path.replace(/\/+$/, '') || '/';
}

export function watchConversions() {
  const prose = document.querySelector<HTMLElement>('article.post .post-body .prose');
  const from = prose ? 'article' : pathOf(location.pathname).split('/')[1] || 'home';
  document.addEventListener('click', event => {
    const a = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!(a instanceof HTMLAnchorElement)) return;
    const path = pathOf(a.pathname);
    if (a.origin === location.origin) {
      if (path === pathOf(location.pathname)) return;
      if (path === '/download') track('download-open', { from });
      else if (path === '/easyagent') track('product-open', { from });
      else if (prose && path.startsWith('/blog/')) track('blog-next');
      else if (prose && /^\/(docs|skills)(\/|$)/.test(path)) track('blog-link', { to: path.split('/')[1] });
    } else if (a.hostname === 'dl.hwj123hwj.asia' && path.startsWith('/dl/easyagent/')) {
      const asset = path.split('/').pop() || '';
      if (/\.(dmg|exe|deb|apk|zip|tar\.gz)$/.test(asset)) {
        const platform = ['darwin','windows','linux','android'].find(os => asset.includes(os)) || 'other';
        track('download-click', { platform, from });
      }
    } else if (a.hostname === 'github.com' && path === '/nightgopher/easyagent') {
      track('product-repo', { from });
    } else if (a.hostname === 'play.hwj123hwj.asia' && prose) {
      track('blog-link', { to: 'games' });
    }
  }, true);
  if (prose) watchReading(prose);
}

function watchReading(article: HTMLElement) {
  // Reading is an estimate: both visible time in the article and depth matter.
  let elapsed = 0;
  let since: number | null = null;
  let halfway = false;
  let reachedEnd = false;
  let timer: number | undefined;
  function update() {
    const now = performance.now();
    if (since !== null) elapsed += now - since;
    since = null;
    window.clearTimeout(timer);
    if (document.hidden) return;
    const {top, bottom, height} = article.getBoundingClientRect();
    if (!height || top >= innerHeight || bottom <= 0) return;
    since = now;
    const depth = (innerHeight - top) / height;
    if (depth >= 0.5 && !halfway) {
      halfway = true;
      track('blog-half');
    }
    if (depth >= 0.9) reachedEnd = true;
    if (reachedEnd && elapsed >= 30000) {
      track('blog-read');
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('visibilitychange', update);
    } else if (reachedEnd) {
      timer = window.setTimeout(update, Math.ceil(30000 - elapsed));
    }
  }
  window.addEventListener('scroll', update, {passive:true});
  window.addEventListener('resize', update);
  document.addEventListener('visibilitychange', update);
  update();
}

export function copied(btn: HTMLElement) {
  const {copyEvent, skillId, skillKind} = btn.dataset;
  if (copyEvent === 'skill-copy' || copyEvent === 'prompt-copy') {
    track(copyEvent, {id: skillId || '', kind: skillKind || 'prompt', source: 'detail'});
  } else if (btn.closest('article.post .prose')) {
    track('blog-code-copy');
  } else if (btn.hasAttribute('data-copy') && ['/easyagent','/download'].includes(pathOf(location.pathname))) {
    track('install-command-copy');
  }
}
