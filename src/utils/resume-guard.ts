export const RESUME_GUARD_RULES: ReadonlyArray<{
  name: string;
  re: RegExp;
}> = [
  { name: "tel: URI", re: /tel:/i },
  { name: "+91 country code", re: /\+91/ },
  {
    name: "10-digit Indian mobile number",
    re: /(?<!\d)[6-9]\d{4}[\s-]?\d{5}(?!\d)/,
  },
  { name: "6-digit PIN code", re: /(?<!\d)[1-9]\d{5}(?!\d)/ },
  { name: "middle dot or bullet glyph", re: /[·•]/ },
  {
    name: "month-level date",
    re: /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(?:19|20)\d{2}\b/i,
  },
  { name: "em dash", re: /—/ },
  {
    name: "banned availability or compensation phrase",
    re: /\b(?:open to remote|hybrid roles|notice period|relocat\w*|compensation|ctc)\b/i,
  },
];

export function findResumeGuardViolations(text: string): string[] {
  const hits: string[] = [];
  for (const { name, re } of RESUME_GUARD_RULES) {
    if (re.test(text)) {
      hits.push(name);
    }
  }
  return hits;
}
