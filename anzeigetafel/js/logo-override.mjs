// Override validation and resolution are independent of match data.
export function httpsLogoUrl(value) {
  const url = new URL(String(value).trim());
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('HTTPS image URL without credentials required');
  return url.href;
}
export function resolveLogo(automatic, override) {
  if (!override || override.mode === 'auto') return automatic || '';
  if (override.mode === 'hidden') return '';
  if (override.mode === 'url') return httpsLogoUrl(override.value);
  if (override.mode === 'upload' && /^data:image\/(png|jpeg|webp|svg\+xml);base64,/i.test(override.value || '')) return override.value;
  throw new Error('Invalid logo override');
}
export function resolveTeamName(automatic, override) {
  return String(override ?? '').trim() || String(automatic ?? '').trim();
}
