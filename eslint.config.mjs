import reactHooks from 'eslint-plugin-react-hooks';
import { oxogConfig } from './eslint.base.mjs';

export default [
  // tests/package/*.tsx (README examples) are type-checked against the packed archive by
  // tests/package/readme-types.mjs; they are in no tsconfig project.
  ...oxogConfig({ browser: true, ignores: ['tests/package/**/*.tsx'] }),
  {
    // The classic hooks rules (rules-of-hooks, exhaustive-deps) for the React adapter
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    // Repo policy kept from 1.x (warnings fail `npm run lint`).
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-non-null-assertion': 'warn',
    },
  },
];
