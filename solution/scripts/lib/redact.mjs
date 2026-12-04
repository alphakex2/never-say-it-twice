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
// URLs with a user and password before the host: the credentials part is dropped
const URL_CREDS = /([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi;

export function redact(text) {
  if (typeof text !== 'string') return text;
  let out = text;
  for (const re of PATTERNS) out = out.replace(re, '[redacted]');
  out = out.replace(ASSIGN, '$1=[redacted]');
  out = out.replace(URL_CREDS, '$1[redacted]@');
  return out;
}
