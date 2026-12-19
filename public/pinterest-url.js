const pinterestDomain = /(?:^|\.)pinterest\.(?:com(?:\.(?:au|br|mx))?|co\.(?:kr|uk)|at|ca|ch|cl|de|dk|es|fr|ie|it|jp|kr|nz|ph|pt|ru|se)$/i;

function isWebUrl(url) {
  return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password && !url.port;
}

export function pinterestPinId(url) {
  if (!isWebUrl(url) || !pinterestDomain.test(url.hostname)) return '';
  return /^\/pin\/(?:[^/]+--)?(\d+)\/?(?:$|\/)/.exec(url.pathname)?.[1] ?? '';
}

export function isPinterestShortUrl(url) {
  return isWebUrl(url) && url.hostname === 'pin.it' && /^\/[a-z\d]+\/?$/i.test(url.pathname);
}

export function isPinterestImageUrl(url) {
  return isWebUrl(url) && url.hostname === 'i.pinimg.com';
}
