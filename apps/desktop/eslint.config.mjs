import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';

/**
 * Design-system guard: raw Tailwind palette classes (bg-rose-500, text-slate-700, ...)
 * bypass the tokens in src/styles/design-tokens.css. Use the semantic colors from
 * tailwind.config.js (primary, surface, muted, line, success, danger, warning, ...).
 */
const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|ring|from|to|via|fill|stroke|divide|placeholder|outline|decoration|accent|caret|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/;

const designSystemPlugin = {
  rules: {
    'no-raw-palette-classes': {
      meta: {
        type: 'suggestion',
        messages: {
          raw: 'Raw palette class "{{cls}}". Use a semantic token from tailwind.config.js (primary, surface, muted, line, success, danger, warning, ...).',
        },
        schema: [],
      },
      create(context) {
        const check = (node, text) => {
          const match = RAW_PALETTE_CLASS.exec(text);
          if (match) context.report({ node, messageId: 'raw', data: { cls: match[0] } });
        };
        return {
          Literal(node) {
            if (typeof node.value === 'string') check(node, node.value);
          },
          TemplateElement(node) {
            check(node, node.value.raw);
          },
        };
      },
    },
  },
};

export default tseslint.config(
  { ignores: ['dist/**', 'release/**', 'node_modules/**', 'coverage/**', 'public/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}', 'test/**/*.{ts,tsx}'],
    plugins: { react, 'react-hooks': reactHooks },
    languageOptions: {
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    settings: { react: { version: 'detect' } },
    rules: {
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'off',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/components/ui/**', 'src/styles/**'],
    plugins: { 'cerami-design': designSystemPlugin },
    rules: {
      'cerami-design/no-raw-palette-classes': 'error',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['@ceramisys/*/src/**', '**/central-api/**', '**/sync-api/**'],
          message: 'Use a public package/API boundary; apps must not import each other or package internals.',
        }],
      }],
    },
  },
  {
    files: ['src/features/**/presentation/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-properties': ['error', {
        object: 'process',
        property: 'env',
        message: 'Presentation must receive validated configuration through its application boundary.',
      }],
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/data/**', '**/database/**', 'better-sqlite3', 'sqlite3', 'sql.js'],
          message: 'Presentation must use a domain use case, not a data adapter or database.',
        }],
      }],
    },
  },
  {
    files: ['src/features/**/domain/**/*.{ts,tsx}', 'src/features/**/application/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-properties': ['error', {
        object: 'process',
        property: 'env',
        message: 'Domain/application code must receive validated configuration by dependency injection.',
      }],
      'no-restricted-imports': ['error', {
        paths: ['react', 'react-dom', 'electron', 'express', 'better-sqlite3', 'sqlite3', 'sql.js'],
        patterns: [{
          group: ['**/presentation/**', '**/database/**'],
          message: 'Domain/application code must not depend on presentation or persistence details.',
        }],
      }],
    },
  },
  {
    files: ['src/features/**/data/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-properties': ['error', {
        object: 'process',
        property: 'env',
        message: 'Data adapters must receive validated configuration through their composition root.',
      }],
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/presentation/**'],
          message: 'Data adapters must not depend on presentation.',
        }],
      }],
    },
  },
  {
    // Boundary: Electron main-process code must read configuration through
    // electron/env.js getEnv() (@ceramisys/config), never process.env directly.
    // OS-provided variables that are not app configuration are exempt.
    files: ['electron/**/*.js'],
    ignores: ['electron/env.js'],
    plugins: {
      'cerami-boundary': {
        rules: {
          'no-direct-process-env': {
            meta: {
              type: 'problem',
              messages: { banned: 'Direct process.env.{{name}} access. Use getEnv() from electron/env.js instead.' },
              schema: [],
            },
            create(context) {
              const OS_EXEMPT = new Set(['APPIMAGE', 'SystemRoot']);
              return {
                MemberExpression(node) {
                  // Only static reads (process.env.FOO) are flagged; computed
                  // access process.env[key] is the .env-file loader's own
                  // mechanism in main.js and stays allowed.
                  if (node.object.type === 'Identifier' && node.object.name === 'process'
                    && node.property.name === 'env' && node.parent.type === 'MemberExpression'
                    && node.parent.object === node && !node.parent.computed
                    && !OS_EXEMPT.has(node.parent.property.name)) {
                    context.report({ node: node.parent, messageId: 'banned', data: { name: node.parent.property.name } });
                  }
                },
              };
            },
          },
        },
      },
    },
    rules: { 'cerami-boundary/no-direct-process-env': 'error' },
  },
  {
    files: ['electron/**/*.js', 'test/**/*.cjs', 'test/**/*.mjs'],
    languageOptions: { globals: { require: 'readonly', module: 'readonly', __dirname: 'readonly', process: 'readonly', console: 'readonly' } },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      'no-undef': 'off',
    },
  },
);