// Type-checks the README's React example (tests/package/*.tsx) against the installed
// archive. JSX needs a .tsx file and `--jsx`, which the standard fixtures (.mts/.cts)
// do not cover, so this smoke test runs the repo's TypeScript itself.
import { execFileSync } from 'node:child_process'
import { copyFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = process.env.OXOG_PACKAGE_ROOT
if (!root)
  throw new Error('Run this through `npm run test:package` (OXOG_PACKAGE_ROOT is not set).')
const fixtures = readdirSync(join(root, 'tests/package')).filter((name) => name.endsWith('.tsx'))
for (const name of fixtures) copyFileSync(join(root, 'tests/package', name), name)
execFileSync(
  process.execPath,
  [
    join(root, 'node_modules/typescript/bin/tsc'),
    '--noEmit',
    '--strict',
    '--module',
    'NodeNext',
    '--moduleResolution',
    'NodeNext',
    '--jsx',
    'react-jsx',
    '--skipLibCheck',
    'false',
    '--types',
    'node',
    '--typeRoots',
    join(root, 'node_modules/@types'),
    ...fixtures,
  ],
  { stdio: 'inherit' }
)
console.log(`README React example types ok (${fixtures.length} files)`)
