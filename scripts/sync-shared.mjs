// Copies the shared AI contract into the Edge Function tree. Deno resolves
// "zod" through supabase/functions/coach/deno.json, so the file is copied as-is.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const files = [['src/domain/ai-schemas.ts', 'supabase/functions/_shared/ai-schemas.ts']];
const check = process.argv.includes('--check');
let stale = false;

for (const [from, to] of files) {
  const src = readFileSync(root + from, 'utf8');
  let cur = '';
  try {
    cur = readFileSync(root + to, 'utf8');
  } catch {}
  if (cur === src) continue;
  if (check) {
    console.error(`${to} is out of date — run npm run sync:shared`);
    stale = true;
  } else {
    writeFileSync(root + to, src);
    console.log(`updated ${to}`);
  }
}
process.exit(stale ? 1 : 0);
