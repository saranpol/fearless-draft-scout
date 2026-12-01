// Pre-commit guard: fail if any licensed GRID data (or an extract of it) is tracked or staged.
import { execSync } from 'node:child_process';

const files = execSync('git ls-files --cached --others --exclude-standard', { encoding: 'utf8' }).split('\n').filter(Boolean);
const bad = files.filter((f) => /\.(zst|jsonl|parquet|sqlite|duckdb)$|stl-hackathon-2026-grid-starter|data-local\/|drafts\.json$|(^|\/)series\.csv$|(^|\/)meta\/.*\.csv$/i.test(f));
if (bad.length) {
  console.error('Licensed GRID data would be committed:\n  ' + bad.join('\n  '));
  process.exit(1);
}
console.log(`OK: ${files.length} files checked, no GRID data.`);
