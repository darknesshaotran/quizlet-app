// Check a post INSERT/UPDATE .sql file before the owner runs it in the Supabase SQL Editor.
// Usage: node scripts/check-post.js <file.sql>
// - body must be wrapped in exactly one pair of $html$ ... $html$
// - the HTML must survive api/posts.js sanitize-html unchanged (no tag/attribute dropped)
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'x';
const fs = require('fs');
const { sanitize } = require('../api/posts');

const file = process.argv[2];
if (!file) { console.error('Usage: node scripts/check-post.js <file.sql>'); process.exit(2); }
const sql = fs.readFileSync(file, 'utf8');
const parts = sql.split('$html$');
const errors = [];
if (parts.length !== 3) errors.push(`expected exactly one $html$...$html$ block, found ${(parts.length - 1)} markers`);
const html = parts[1] || '';
const out = sanitize(html);
const tags = s => (s.match(/<[a-z][a-z0-9]*/gi) || []).map(t => t.toLowerCase());
const attrs = s => (s.match(/\s[a-z-]+=/gi) || []).length;
const count = arr => arr.reduce((m, t) => (m[t] = (m[t] || 0) + 1, m), {});
const a = count(tags(html)), b = count(tags(out));
for (const t of Object.keys(a)) if ((b[t] || 0) < a[t]) errors.push(`tag ${t}> removed by sanitizer (${a[t] - (b[t] || 0)}x)`);
const lost = attrs(html) - attrs(out.replace(/ (target|rel|loading)="[^"]*"/g, ''));
if (lost > 0) errors.push(`${lost} attribute(s) removed by sanitizer (style/on*/data-* are not allowed)`);
const slug = (sql.match(/'([a-z0-9-]+)'/) || [])[1];
if (!slug) errors.push('no slug found (must match ^[a-z0-9-]+$)');

if (errors.length) { console.error('FAIL ' + file + '\n- ' + errors.join('\n- ')); process.exit(1); }
console.log(`OK ${file}: slug=${slug}, ${html.length} chars of HTML, ${Object.values(a).reduce((x, y) => x + y, 0)} tags`);
