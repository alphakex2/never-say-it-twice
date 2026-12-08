// Remove secrets before anything is stored. A decision keeps the rule and its reason, never a credential.
const PATTERNS = [
  /sk-(?:ant-)?[A-Za-z0-9_-]{16,}/g,                     // Anthropic / OpenAI style keys
  /\b(?:ghp|gho|ghs|ghu|ghr)_[A-Za-z0-9]{20,}/g,         // GitHub tokens
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bnpm_[A-Za-z0-9]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,                               // AWS access key id
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,                     // Slack
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, // JWT
  /[Bb]earer\s+[A-Za-z0-9._~+/-]{16,}/g,
];
// KEY=value where the name says it is secret (.env style); keeps the name, drops the value.
const ASSIGN = /\b([A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY|ACCESS_KEY|CREDENTIALS?)[A-Z0-9_]*)\s*[=:]\s*("[^"]*"|'[^']*'|\S+)/gi;
// Any NAME=value / name: value / --name=value whose name has a secret-sounding segment (PAYMENT_SIGNING_KEY, SENTRY_DSN,
// session_key, --key). Step 12: a .env value named PAYMENT_SIGNING_KEY reached a decision's text verbatim.
const NAMED = /(?<![A-Za-z0-9_])([A-Za-z][A-Za-z0-9_-]*)\s*([=:])\s*("[^"]*"|'[^']*'|[^\s"'`]+)/g;
const SECRET_SEGMENT = /^(?:key|keys|secret|secrets|token|tokens|password|passwd|pwd|pass|dsn|auth|salt|signing|credential|credentials|apikey|privatekey|cookie)$/i;
const secretName = name => name.split(/[_-]+/).some(seg => SECRET_SEGMENT.test(seg));
// A bare opaque value: 20+ characters of letters, digits, _ or -, with at least two each of upper case, lower case and
// digits. Generated keys look like this; paths (split at / and .), git SHAs (lower-case hex) and identifiers do not.
const OPAQUE = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/g;
const count = (s, re) => (s.match(re) || []).length;
const opaque = s => count(s, /[A-Z]/g) >= 2 && count(s, /[a-z]/g) >= 2 && count(s, /[0-9]/g) >= 2;
// URLs with a user and password before the host: the credentials part is dropped
const URL_CREDS = /([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi;

export function redact(text) {
  if (typeof text !== 'string') return text;
  let out = text;
  for (const re of PATTERNS) out = out.replace(re, '[redacted]');
  out = out.replace(ASSIGN, '$1=[redacted]');
  // With ":" (prose such as "auth: uses OAuth") only a value with a digit or 16+ characters is taken for a secret.
  out = out.replace(NAMED, (m, name, sep, v) => (secretName(name) && (sep === '=' || /[0-9]/.test(v) || v.length >= 16) ? `${name}=[redacted]` : m));
  out = out.replace(URL_CREDS, '$1[redacted]@');
  out = out.replace(OPAQUE, m => (opaque(m) ? '[redacted]' : m));
  return out;
}
