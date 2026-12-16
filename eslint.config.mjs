// Root boundary lint for shared packages (packages/**).
// NOTE: @nx/eslint-plugin was evaluated and deferred — its tslib peer breaks
// under this repo's hoisted install. These inline rules enforce the same
// invariants with zero new dependencies, following the pattern already used
// in apps/desktop/eslint.config.mjs (cerami-design plugin).
// Run via the desktop workspace ESLint (root has no eslint dep of its own):
//   node apps/desktop/node_modules/eslint/bin/eslint.js --config eslint.config.mjs packages/domain packages/config

const boundariesPlugin = {
  rules: {
    // Shared packages must not read ambient globals directly; callers pass
    // values in (see @ceramisys/config parse* functions taking `raw`).
    'no-ambient-globals': {
      meta: {
        type: 'problem',
        messages: { banned: 'Forbidden ambient access "{{name}}" in shared packages. Pass values in explicitly.' },
        schema: [],
      },
      create(context) {
        return {
          MemberExpression(node) {
            const obj = node.object;
            if (obj.type === 'Identifier' && obj.name === 'process' && node.property.name === 'env') {
              context.report({ node, messageId: 'banned', data: { name: 'process.env' } });
            }
            if (obj.type === 'Identifier' && obj.name === 'localStorage') {
              context.report({ node, messageId: 'banned', data: { name: 'localStorage' } });
            }
          },
        };
      },
    },
    'no-cross-package-imports': {
      meta: {
        type: 'problem',
        messages: { banned: 'Import "{{src}}" violates package boundaries from "{{pkg}}". Allowed: {{allowed}}.' },
        schema: [{ minimum: 1, items: { type: 'object', additionalProperties: true } }],
      },
      create(context) {
        const options = context.options[0] || {};
        const allowed = options.allowedImports || [];
        const pkg = options.pkg || '';
        const isAllowed = (src) =>
          allowed.some((re) => new RegExp(re).test(src))
          || src.startsWith('.')
          || src.startsWith('node:');
        return {
          ImportDeclaration(node) {
            if (!isAllowed(node.source.value)) {
              context.report({ node, messageId: 'banned', data: { src: node.source.value, pkg, allowed: allowed.join(', ') } });
            }
          },
          CallExpression(node) {
            if (node.callee.type === 'Identifier' && node.callee.name === 'require'
              && node.arguments[0]?.type === 'Literal' && typeof node.arguments[0].value === 'string'
              && !isAllowed(node.arguments[0].value)) {
              context.report({ node, messageId: 'banned', data: { src: node.arguments[0].value, pkg, allowed: allowed.join(', ') } });
            }
          },
        };
      },
    },
  },
};

export default [
  { ignores: ['**/node_modules/**', '**/dist/**'] },
  {
    files: ['packages/domain/**/*.js'],
    plugins: { 'cerami-boundaries': boundariesPlugin },
    rules: {
      'cerami-boundaries/no-ambient-globals': 'error',
      // Domain is the lowest layer: it may use only @ceramisys/config (env
      // parsing) among workspace packages — never ui/api-client/apps.
      'cerami-boundaries/no-cross-package-imports': ['error', {
        pkg: '@ceramisys/domain',
        allowedImports: ['^@ceramisys/config($|/)'],
      }],
    },
  },
  {
    files: ['packages/api-client/**/*.js'],
    plugins: { 'cerami-boundaries': boundariesPlugin },
    rules: {
      'cerami-boundaries/no-ambient-globals': 'error',
      // API client is a leaf transport adapter: no workspace imports.
      'cerami-boundaries/no-cross-package-imports': ['error', {
        pkg: '@ceramisys/api-client',
        allowedImports: [],
      }],
    },
  },
  {
    files: ['packages/test-utils/**/*.js'],
    plugins: { 'cerami-boundaries': boundariesPlugin },
    rules: {
      'cerami-boundaries/no-ambient-globals': 'error',
      // Test utilities are a leaf: no workspace imports.
      'cerami-boundaries/no-cross-package-imports': ['error', {
        pkg: '@ceramisys/test-utils',
        allowedImports: [],
      }],
    },
  },
  {
    files: ['packages/config/**/*.js'],
    plugins: { 'cerami-boundaries': boundariesPlugin },
    rules: {
      'cerami-boundaries/no-ambient-globals': 'error',
      // Config is the foundation package: no workspace imports at all.
      'cerami-boundaries/no-cross-package-imports': ['error', {
        pkg: '@ceramisys/config',
        allowedImports: [],
      }],
    },
  },
];
