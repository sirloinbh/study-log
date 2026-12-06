// The address of one download; a blank end of the range is left out, so no range exports everything.
export function exportPath(path: string, from: string, to: string) {
  const range: [string, string][] = [
    ['from', from],
    ['to', to],
  ];
  const query = range
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&');
  return query ? `${path}?${query}` : path;
}
