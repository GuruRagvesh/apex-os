/** External handoffs only. None of these helpers records a completed communication. */
export function phoneForLink(raw?: string): string | null {
  const value = raw?.trim() ?? "";
  if (!/^[+\d\s().-]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 ? `${value.startsWith("+") ? "+" : ""}${digits}` : null;
}

export function whatsappLinks(raw?: string) {
  const phone = phoneForLink(raw);
  // An explicit international prefix is required; a local number does not imply a country.
  if (!phone || !/^\+[1-9]\d{6,14}$/.test(phone)) return null;
  const digits = phone.slice(1);
  return { mobile: `https://wa.me/${digits}`, web: `https://web.whatsapp.com/send?phone=${digits}` };
}

export function emailComposeLinks(raw?: string) {
  const email = raw?.trim() ?? "";
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return null;
  const to = encodeURIComponent(email);
  return { gmail: `https://mail.google.com/mail/u/0/?view=cm&fs=1&to=${to}`,
    outlook: `https://outlook.office.com/mail/deeplink/compose?to=${to}`, default: `mailto:${to}` };
}

export function linkedinProfileLink(raw?: string): string | null {
  let value = raw?.trim() ?? "";
  if (!value) return null;
  if (/^[a-z\d_-]+$/i.test(value)) value = `https://www.linkedin.com/in/${value}`;
  else if (/^(?:www\.)?linkedin\.com\//i.test(value)) value = `https://${value}`;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    if (!(url.hostname === 'linkedin.com' || url.hostname.endsWith('.linkedin.com'))) return null;
    if (!/^\/(?:in|company|pub)\/[^/]+/.test(url.pathname)) return null;
    url.protocol = 'https:';
    return url.href;
  } catch { return null; }
}
