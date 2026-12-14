import { optedOut, primaryDomain } from './analytics-preference';

export function browserExcluded() {
  try {
    return optedOut(document.cookie);
  } catch {
    return true;
  }
}

export function loadTracker() {
  const domains = [primaryDomain, 'www.' + primaryDomain, 'nightgopher.github.io'];
  if (!domains.includes(location.hostname) || document.getElementById('analytics-settings') ||
      browserExcluded() || navigator.doNotTrack === '1' || ('globalPrivacyControl' in navigator && navigator.globalPrivacyControl)) return;

  // An already-open tab must stop sending events when another tab opts out.
  Object.assign(window, {
    hwjBeforeSend: (_type: string, payload: unknown) => browserExcluded() ? null : payload
  });
  const script = document.createElement('script');
  script.src = 'https://stats.hwj123hwj.asia/script.js';
  script.async = true;
  Object.assign(script.dataset, {
    websiteId: '99bac9db-f84d-4f21-9e36-664d2665f35e',
    domains: domains.join(','),
    beforeSend: 'hwjBeforeSend',
    doNotTrack: 'true',
    excludeHash: 'true'
  });
  document.head.append(script);
}
