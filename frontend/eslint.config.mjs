import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'

const config = [
  ...nextVitals,
  ...nextTs,
  {
    // Fetch-on-mount effects call setState (setLoading) by design; the rule
    // flags every one of them, so it stays a warning rather than an error.
    rules: { 'react-hooks/set-state-in-effect': 'warn' },
  },
  {
    // Owned by another change; remove this block once that page is typed.
    files: ['app/(dashboard)/dashboard/settings/page.tsx'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': 'warn',
    },
  },
  { ignores: ['.next/**', 'node_modules/**', 'next-env.d.ts'] },
]

export default config
