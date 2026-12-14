const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = process.cwd();
const syncMethods = new Set(['query', 'run', 'exec']);
const convertedCashierReadMethods = new Set([
  'getAllRegistersAsync',
  'getActiveShiftAsync',
  'getLastClosedShiftAsync',
  'getRecentShiftsAsync',
  'getSuggestedOpeningBalanceAsync',
  'getShiftAutoCloseScheduleAsync',
  'getExpenseCategoriesAsync',
  'getAllExpensesAsync',
]);

function readTypeScriptConfig() {
  const configPath = path.join(root, 'tsconfig.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  assert.equal(config.error, undefined, 'TypeScript config should be readable');
  return ts.parseJsonConfigFileContent(config.config, ts.sys, root).options;
}

function listTypeScriptFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) return listTypeScriptFiles(filePath);
    return entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')
      ? [filePath]
      : [];
  });
}

function isDatabaseApiCall(node, checker) {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false;
  if (!syncMethods.has(node.expression.name.text)) return false;

  const declaration = checker.getResolvedSignature(node)?.declaration;
  if (!declaration) return false;
  const declarationPath = path.relative(root, declaration.getSourceFile().fileName).replace(/\\/g, '/');
  return declarationPath === 'src/database/repositories/databaseManager.ts'
    || declarationPath === 'node_modules/@types/sql.js/index.d.ts';
}

function countDatabaseCalls(node, checker) {
  const counts = { query: 0, run: 0, exec: 0 };
  function visit(current) {
    if (isDatabaseApiCall(current, checker)) {
      counts[current.expression.name.text] += 1;
    }
    ts.forEachChild(current, visit);
  }
  visit(node);
  return counts;
}

function sumCounts(counts) {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

test('service database calls stay within the AST baseline', () => {
  const restaurantDirectory = path.join(root, 'src', 'services', 'domains', 'restaurant');
  const cashierServicePath = path.join(root, 'src', 'services', 'domains', 'finance', 'CashierService.ts');
  const inventoryDirectory = path.join(root, 'src', 'services', 'domains', 'inventory');
  const purchaseDirectory = path.join(root, 'src', 'services', 'domains', 'purchases');
  const files = [
    ...listTypeScriptFiles(restaurantDirectory),
    ...listTypeScriptFiles(inventoryDirectory),
    ...listTypeScriptFiles(purchaseDirectory),
    cashierServicePath,
  ];
  const program = ts.createProgram(files, readTypeScriptConfig());
  const checker = program.getTypeChecker();
  const baseline = new Map([
    ['restaurant', { query: 596, run: 346, exec: 0 }],
    ['cashier', { query: 17, run: 29, exec: 2 }],
    ['inventory', { query: 264, run: 175, exec: 0 }],
    ['purchases', { query: 51, run: 57, exec: 0 }],
  ]);
  const actual = {
    restaurant: { query: 0, run: 0, exec: 0 },
    cashier: { query: 0, run: 0, exec: 0 },
    inventory: { query: 0, run: 0, exec: 0 },
    purchases: { query: 0, run: 0, exec: 0 },
  };

  for (const filePath of files) {
    const sourceFile = program.getSourceFile(filePath);
    assert.ok(sourceFile, `Expected TypeScript source: ${path.relative(root, filePath)}`);
    let scope = 'restaurant';
    if (filePath === cashierServicePath) scope = 'cashier';
    else if (filePath.includes(`${path.sep}domains${path.sep}inventory${path.sep}`)) scope = 'inventory';
    else if (filePath.includes(`${path.sep}domains${path.sep}purchases${path.sep}`)) scope = 'purchases';
    const counts = countDatabaseCalls(sourceFile, checker);
    for (const method of syncMethods) actual[scope][method] += counts[method];
  }

  for (const [scope, limits] of baseline) {
    for (const method of syncMethods) {
      assert.ok(
        actual[scope][method] <= limits[method],
        `${scope} added synchronous DatabaseManager/sql.js ${method} calls: ${actual[scope][method]} > ${limits[method]}`
      );
    }
  }
});

test('async cashier read methods do not call synchronous database APIs', () => {
  const filePath = path.join(root, 'src', 'services', 'domains', 'finance', 'CashierService.ts');
  const program = ts.createProgram([filePath], readTypeScriptConfig());
  const checker = program.getTypeChecker();
  const sourceFile = program.getSourceFile(filePath);
  assert.ok(sourceFile, 'Expected CashierService source');

  const methods = new Map();
  function visit(node) {
    if (ts.isClassDeclaration(node) && node.name?.text === 'CashierService') {
      for (const member of node.members) {
        if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name)) {
          methods.set(member.name.text, member);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);

  for (const methodName of convertedCashierReadMethods) {
    const method = methods.get(methodName);
    assert.ok(method?.body, `Expected ${methodName} to exist`);
    const counts = countDatabaseCalls(method.body, checker);
    assert.equal(sumCounts(counts), 0, `${methodName} must use async database APIs`);
  }
});
