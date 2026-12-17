'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');

function checkJavaScript(source, label) {
  const result = spawnSync(process.execPath, ['--check', '-'], {
    input: source,
    encoding: 'utf8'
  });
  if (result.status !== 0) {
    process.stderr.write('\n[SYNTAX ERROR] ' + label + '\n');
    process.stderr.write(result.stderr || result.stdout || 'Node syntax check failed.\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write('[OK] ' + label + '\n');
}

checkJavaScript(fs.readFileSync(path.join(root, 'server.js'), 'utf8'), 'server.js');
checkJavaScript(fs.readFileSync(path.join(root, 'languages.js'), 'utf8'), 'languages.js');

for (const htmlName of ['index.html', 'strike_arena-pc.html', 'strike_arena-mobile.html']) {
  const html = fs.readFileSync(path.join(root, htmlName), 'utf8');
  const scriptTags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  let inlineCount = 0;

  for (let i = 0; i < scriptTags.length; i++) {
    const attrs = scriptTags[i][1] || '';
    const source = scriptTags[i][2] || '';
    if (/\bsrc\s*=/.test(attrs) || !source.trim()) continue;
    const typeMatch = attrs.match(/\btype\s*=\s*["']([^"']+)["']/i);
    const type = typeMatch ? typeMatch[1].toLowerCase() : 'text/javascript';
    if (!/(javascript|ecmascript)/.test(type)) continue;
    inlineCount++;
    checkJavaScript(source, htmlName + ' inline script #' + inlineCount);
  }

  if (inlineCount === 0) {
    process.stderr.write('[SYNTAX ERROR] No inline JavaScript blocks found in ' + htmlName + '.\n');
    process.exitCode = 1;
  }
}

if (process.exitCode) process.exit(process.exitCode);
process.stdout.write('All JavaScript syntax checks passed.\n');
