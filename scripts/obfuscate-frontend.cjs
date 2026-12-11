const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Worker, isMainThread, parentPort } = require('node:worker_threads');
const JavaScriptObfuscator = require('javascript-obfuscator');

const OBFUSCATOR_OPTIONS = {
  compact: true,
  // Control-flow flattening, string splitting, object-key transforms and
  // numeric expression rewriting inflate the bundle ~4x and slow every page.
  // Keeping identifier renaming + the string array preserves IP protection at
  // a fraction of the size (measured ~1.84x instead of ~4x on vendor-react).
  controlFlowFlattening: false,
  deadCodeInjection: false, // keep performance snappy
  debugProtection: false, // handled by Electron
  disableConsoleOutput: false,
  identifierNamesGenerator: 'hexadecimal',
  log: false,
  numbersToExpressions: false,
  renameGlobals: false,
  selfDefending: false,
  simplify: true,
  splitStrings: false,
  stringArray: true,
  stringArrayCallsTransform: false,
  stringArrayEncoding: ['none'],
  stringArrayIndexShift: false,
  stringArrayRotate: true,
  stringArrayShuffle: false,
  stringArrayWrappersCount: 1,
  stringArrayWrappersChainedCalls: false,
  stringArrayWrappersParametersMaxCount: 4,
  stringArrayWrappersType: 'function',
  stringArrayThreshold: 0.3,
  transformObjectKeys: false,
  unicodeEscapeSequence: false,
};

function obfuscateFile(filePath) {
  const code = fs.readFileSync(filePath, 'utf8');
  const obfuscationResult = JavaScriptObfuscator.obfuscate(code, OBFUSCATOR_OPTIONS);
  fs.writeFileSync(filePath, obfuscationResult.getObfuscatedCode(), 'utf8');
}

if (!isMainThread) {
  parentPort.on('message', (task) => {
    if (!task) {
      process.exit(0);
    }
    try {
      obfuscateFile(task.filePath);
      parentPort.postMessage({ ok: true, file: task.file });
    } catch (error) {
      parentPort.postMessage({
        ok: false,
        file: task.file,
        error: error && error.stack ? error.stack : String(error),
      });
    }
  });
} else {
  const distDir = path.join(__dirname, '../dist/assets');

  if (!fs.existsSync(distDir)) {
    throw new Error(`Frontend assets directory not found: ${distDir}`);
  }

  console.log('🔒 Starting JavaScript Obfuscation on Frontend bundle...');

  const files = fs.readdirSync(distDir, { withFileTypes: true })
    .filter((entry) => entry.isFile()
      && entry.name.endsWith('.js')
      // vendor-* chunks are public third-party libraries: obfuscating them only
      // inflates parse/compile time (xlsx grew ~7x) without protecting any IP.
      && !entry.name.startsWith('vendor-')
      && !entry.name.includes('vendor-sqlite')
      && !entry.name.includes('sql-wasm')
      && !entry.name.startsWith('pdf.worker-'))
    .map((entry) => ({
      file: entry.name,
      filePath: path.join(distDir, entry.name),
      size: fs.statSync(path.join(distDir, entry.name)).size,
    }))
    // Process largest files first so workers don't tail on a huge chunk at the end.
    .sort((a, b) => b.size - a.size);

  console.log(`Found ${files.length} frontend JavaScript files eligible for obfuscation.`);

  async function runParallelObfuscation() {
    if (files.length === 0) {
      console.log('✅ Obfuscated all 0 frontend files.');
      return;
    }

    const cpuCount = os.cpus().length || 2;
    const workerCount = Math.min(files.length, Math.max(1, Math.min(cpuCount - 1, 6)));
    console.log(`Using ${workerCount} parallel worker(s)...`);

    let nextIndex = 0;
    let obfuscatedCount = 0;
    let failed = false;

    await new Promise((resolve, reject) => {
      const workers = [];

      const terminateAll = () => {
        for (const w of workers) {
          w.terminate().catch(() => {});
        }
      };

      const dispatchNext = (worker) => {
        if (failed) return;
        if (nextIndex >= files.length) {
          worker.postMessage(null);
          return;
        }
        const task = files[nextIndex++];
        worker.postMessage({ file: task.file, filePath: task.filePath });
      };

      for (let i = 0; i < workerCount; i++) {
        const worker = new Worker(__filename);
        workers.push(worker);

        worker.on('message', (msg) => {
          if (failed) return;
          if (!msg.ok) {
            failed = true;
            terminateAll();
            reject(new Error(`Failed to obfuscate ${msg.file}: ${msg.error}`));
            return;
          }
          obfuscatedCount++;
          console.log(`  ✓ Obfuscated (${obfuscatedCount}/${files.length}): ${msg.file}`);
          if (obfuscatedCount === files.length) {
            terminateAll();
            resolve();
            return;
          }
          dispatchNext(worker);
        });

        worker.on('error', (error) => {
          if (failed) return;
          failed = true;
          terminateAll();
          reject(error);
        });

        worker.on('exit', (code) => {
          if (!failed && code !== 0 && obfuscatedCount < files.length) {
            failed = true;
            terminateAll();
            reject(new Error(`Obfuscation worker exited unexpectedly with code ${code}`));
          }
        });

        dispatchNext(worker);
      }
    });

    if (obfuscatedCount !== files.length) {
      throw new Error(`Obfuscation incomplete: processed ${obfuscatedCount} of ${files.length} frontend files.`);
    }

    console.log(`✅ Obfuscated all ${obfuscatedCount} frontend files.`);
  }

  runParallelObfuscation().catch((error) => {
    console.error('❌ Frontend obfuscation failed:', error);
    process.exit(1);
  });
}
