#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-ssr',
  'release',
  'build',
  '.git',
  '.vscode',
  '.idea',
  'coverage',
  '.cache',
]);

const IGNORED_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  '.DS_Store',
  'Thumbs.db',
  'gemini-context.md',
]);

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.tiff',
  '.mp4', '.mp3', '.wav', '.ogg', '.webm', '.mov', '.avi',
  '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.pdf', '.zip', '.tar', '.gz', '.7z', '.rar',
  '.exe', '.dll', '.so', '.dylib', '.node', '.bin', '.asar',
  '.map', '.min.js', '.min.css',
]);

const LANG_MAP = {
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'jsx',
  '.ts': 'typescript',
  '.tsx': 'tsx',
  '.json': 'json',
  '.html': 'html',
  '.htm': 'html',
  '.css': 'css',
  '.scss': 'scss',
  '.md': 'markdown',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.sh': 'bash',
  '.ps1': 'powershell',
  '.svg': 'xml',
  '.xml': 'xml',
  '.txt': 'text',
};

function parseArgs(argv) {
  const opts = {
    out: path.join(ROOT_DIR, 'gemini-context.md'),
    includeSvg: false,
    includeSelf: false,
    redact: true,
    stdout: false,
    clip: false,
    maxFileBytes: 200 * 1024,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out' || arg === '-o') {
      const next = argv[++i];
      if (!next) {
        console.error('Error: --out requires a file path.');
        process.exit(1);
      }
      opts.out = path.resolve(process.cwd(), next);
    } else if (arg === '--include-svg') {
      opts.includeSvg = true;
    } else if (arg === '--include-self') {
      opts.includeSelf = true;
    } else if (arg === '--no-redact') {
      opts.redact = false;
    } else if (arg === '--stdout') {
      opts.stdout = true;
    } else if (arg === '--clip') {
      opts.clip = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: node scripts/export-context.js [options]

Options:
  -o, --out <path>   Output markdown file path (default: gemini-context.md)
  --clip             Copy the generated context to the system clipboard
  --stdout           Print the context to stdout instead of writing a file
  --no-redact        Disable automatic redaction of hardcoded secrets/passwords
  --include-svg      Include .svg files (excluded by default to save tokens)
  --include-self     Include this export script in the output
  -h, --help         Show this help message`);
      process.exit(0);
    }
  }

  return opts;
}

const SECRET_PATTERNS = [
  // Hardcoded string literals assigned to sensitive keys (including `env || 'fallback'` patterns)
  {
    regex: /(\b(?:clientSecret|secret|password|passwd|pwd|apiKey|api_key|accessKey|access_key|privateKey|private_key|authToken|auth_token)\s*[:=]\s*(?:[^\r\n'"`]*?(?:\|\||\?\?)\s*)?)(['"`])([^'"`\r\n]+)\2/gi,
    replace: '$1$2[REDACTED]$2',
  },
  // Connection string access keys (e.g., Azure ACS / Storage)
  {
    regex: /(\b(?:accesskey|SharedAccessKey|AccountKey)=)([^;'"`\s]+)/gi,
    replace: '$1[REDACTED]',
  },
];

function redactSecrets(text) {
  let count = 0;
  let redacted = text;
  for (const { regex, replace } of SECRET_PATTERNS) {
    redacted = redacted.replace(regex, (...args) => {
      count += 1;
      const fullMatch = args[0];
      return fullMatch.replace(new RegExp(regex.source, regex.flags.replace('g', '')), replace);
    });
  }
  return { content: redacted, count };
}

function isEnvFile(name) {
  return (name === '.env' || name.startsWith('.env.')) && name !== '.env.example';
}

function isLikelyBinary(buffer) {
  const sampleLen = Math.min(buffer.length, 8000);
  for (let i = 0; i < sampleLen; i++) {
    if (buffer[i] === 0) return true;
  }
  return false;
}

function getFence(content) {
  const matches = content.match(/`{3,}/g);
  if (!matches) return '```';
  const maxLen = Math.max(...matches.map((m) => m.length));
  return '`'.repeat(maxLen + 1);
}

function collectFiles(dir, opts, results = [], skipped = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(ROOT_DIR, fullPath).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      collectFiles(fullPath, opts, results, skipped);
      continue;
    }

    if (!entry.isFile()) continue;
    if (path.resolve(fullPath) === path.resolve(opts.out)) continue;
    if (!opts.includeSelf && path.resolve(fullPath) === path.resolve(__filename)) continue;
    if (IGNORED_FILES.has(entry.name)) continue;

    if (isEnvFile(entry.name)) {
      skipped.push(`${relPath} (env file excluded for safety)`);
      continue;
    }

    const ext = path.extname(entry.name).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext) || (ext === '.svg' && !opts.includeSvg)) {
      skipped.push(`${relPath} (binary/asset)`);
      continue;
    }

    const stat = fs.statSync(fullPath);
    if (stat.size > opts.maxFileBytes) {
      skipped.push(`${relPath} (exceeds ${Math.round(opts.maxFileBytes / 1024)} KB)`);
      continue;
    }

    const buf = fs.readFileSync(fullPath);
    if (isLikelyBinary(buf)) {
      skipped.push(`${relPath} (binary content)`);
      continue;
    }

    results.push({
      relPath,
      ext,
      content: buf.toString('utf8'),
    });
  }

  return { results, skipped };
}

function buildTree(relPaths) {
  const root = {};
  for (const relPath of relPaths) {
    const parts = relPath.split('/');
    let node = root;
    for (const part of parts) {
      if (!node[part]) node[part] = {};
      node = node[part];
    }
  }

  function render(node, prefix = '') {
    const keys = Object.keys(node).sort((a, b) => {
      const aIsDir = Object.keys(node[a]).length > 0;
      const bIsDir = Object.keys(node[b]).length > 0;
      if (aIsDir !== bIsDir) return aIsDir ? -1 : 1;
      return a.localeCompare(b);
    });

    const lines = [];
    keys.forEach((key, idx) => {
      const isLast = idx === keys.length - 1;
      const connector = isLast ? '└── ' : '├── ';
      const children = node[key];
      const isDir = Object.keys(children).length > 0;
      lines.push(`${prefix}${connector}${key}${isDir ? '/' : ''}`);
      if (isDir) {
        const nextPrefix = prefix + (isLast ? '    ' : '│   ');
        lines.push(...render(children, nextPrefix));
      }
    });
    return lines;
  }

  return ['.', ...render(root)].join('\n');
}

function copyToClipboard(text) {
  if (process.platform === 'win32') {
    const res = spawnSync('clip', { input: text, encoding: 'utf8' });
    return res.status === 0;
  }
  if (process.platform === 'darwin') {
    const res = spawnSync('pbcopy', { input: text, encoding: 'utf8' });
    return res.status === 0;
  }
  const res = spawnSync('xclip', ['-selection', 'clipboard'], { input: text, encoding: 'utf8' });
  return res.status === 0;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  let projectName = path.basename(ROOT_DIR);
  const pkgPath = path.join(ROOT_DIR, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg.name) projectName = pkg.name;
    } catch {
      // Ignore invalid package.json
    }
  }

  const { results, skipped } = collectFiles(ROOT_DIR, opts);
  const tree = buildTree(results.map((f) => f.relPath));

  let totalLines = 0;
  let totalRedactions = 0;
  const sections = [];

  for (const file of results) {
    let content = file.content;
    if (opts.redact) {
      const res = redactSecrets(content);
      content = res.content;
      totalRedactions += res.count;
    }
    const lineCount = content.split(/\r?\n/).length;
    totalLines += lineCount;
    const lang = LANG_MAP[file.ext] || '';
    const fence = getFence(content);
    const body = content.endsWith('\n') ? content : `${content}\n`;
    sections.push(`## \`${file.relPath}\`\n\n${fence}${lang}\n${body}${fence}`);
  }

  const header = [
    `# Codebase Context: ${projectName}`,
    '',
    `- **Generated:** ${new Date().toISOString()}`,
    `- **Included files:** ${results.length}`,
    `- **Total lines:** ${totalLines}`,
    '',
    '## Project Structure',
    '',
    '```text',
    tree,
    '```',
    '',
    '---',
    '',
  ].join('\n');

  const output = `${header}${sections.join('\n\n')}\n`;
  const approxTokens = Math.ceil(output.length / 4);

  if (opts.stdout) {
    process.stdout.write(output);
  } else {
    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    fs.writeFileSync(opts.out, output, 'utf8');
    console.log(`Exported ${results.length} files (${totalLines} lines, ~${approxTokens.toLocaleString()} tokens)`);
    if (opts.redact && totalRedactions > 0) {
      console.log(`Redacted ${totalRedactions} hardcoded secret value(s) for safety (pass --no-redact to keep).`);
    }
    console.log(`Output: ${opts.out}`);
    if (skipped.length > 0) {
      console.log(`Skipped ${skipped.length} non-code/excluded files:`);
      for (const s of skipped) console.log(`  - ${s}`);
    }
  }

  if (opts.clip) {
    const ok = copyToClipboard(output);
    console.error(ok ? 'Copied context to clipboard.' : 'Warning: Could not copy to clipboard.');
  }
}

main();
