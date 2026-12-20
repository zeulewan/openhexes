import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['ios/OpenHexes/GameRuntime.js'] },
  js.configs.recommended,
  {
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'none' }],
    },
  },
  {
    files: ['js/*.js', 'js/ui/**/*.js', 'js/i18n/device.js', 'support/*.js', 'website/*.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['tests/**/*.mjs', 'server/*.mjs', 'tools/**/*.mjs', '*.config.js', 'ios/engine/build.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['ios/engine/runtime.js'],
    languageOptions: {
      globals: {
        ...globals.browser,
        nativeCloseConnection: 'readonly',
        nativeClosePeer: 'readonly',
        nativeConnectPeer: 'readonly',
        nativeRequestRelay: 'readonly',
        nativeConfigureRelay: 'readonly',
        nativeNotice: 'readonly',
        nativeOpenPeer: 'readonly',
        nativePublish: 'readonly',
        nativeSend: 'readonly',
      },
    },
  },
];
