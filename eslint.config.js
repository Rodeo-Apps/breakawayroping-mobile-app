// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*', 'supabase/**', 'scripts/**'],
  },
  {
    // React Compiler advisories added in eslint-config-expo 57. The existing
    // screens (shared with BarrelConnect) predate them; they are warnings until
    // those screens are refactored. See LAUNCH_CHECKLIST.md.
    rules: {
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/static-components': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
    },
  },
]);
