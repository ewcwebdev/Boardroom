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
  'gemini-context',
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
    out: null,
    single: false,
    maxLines: 2000,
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
        console.error('Error: --out requires a path.');
        process.exit(1);
      }
      opts.out = path.resolve(process.cwd(), next);
    } else if (arg === '--single') {
      opts.single = true;
    } else if (arg === '--max-lines') {
      const next = argv[++i];
      const parsed = Number(next);
      if (!next || !Number.isInteger(parsed) || parsed <= 0) {
        console.error('Error: --max-lines requires a positive integer.');
        process.exit(1);
      }
      opts.maxLines = parsed;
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
  -o, --out <path>   Output directory (default: gemini-context/) or file with --single
  --single           Export into a single combined file (default out: gemini-context.md)
  --max-lines <n>    Soft max source lines per chunk in multi-file mode (default: 2000)
  --clip             Copy the generated context to the system clipboard
  --stdout           Print a single combined context to stdout instead of writing files
  --no-redact        Disable automatic redaction of hardcoded secrets/passwords
  --include-svg      Include .svg files (excluded by default to save tokens)
  --include-self     Include this export script in the output
  -h, --help         Show this help message`);
      process.exit(0);
    }
  }

  if (!opts.out) {
    opts.out = opts.single
      ? path.join(ROOT_DIR, 'gemini-context.md')
      : path.join(ROOT_DIR, 'gemini-context');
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

  const resolvedOut = path.resolve(opts.out);

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const resolvedFull = path.resolve(fullPath);
    const relPath = path.relative(ROOT_DIR, fullPath).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      if (!opts.single && !opts.stdout && resolvedFull === resolvedOut) continue;
      collectFiles(fullPath, opts, results, skipped);
      continue;
    }

    if (!entry.isFile()) continue;
    if (resolvedFull === resolvedOut) continue;
    if (!opts.includeSelf && resolvedFull === path.resolve(__filename)) continue;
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

function getGroupForFile(relPath) {
  if (!relPath.includes('/') || relPath.startsWith('electron/')) {
    return {
      order: 1,
      slug: '01-electron-and-config',
      title: 'Electron Main Process & Project Config',
    };
  }
  if (relPath.startsWith('src/hooks/')) {
    return {
      order: 3,
      slug: '03-hooks',
      title: 'React Custom Hooks',
    };
  }
  if (relPath.startsWith('src/components/tv/')) {
    return {
      order: 4,
      slug: '04-tv-components',
      title: 'Wall TV Display Components',
    };
  }
  if (relPath.startsWith('src/components/touch/')) {
    return {
      order: 5,
      slug: '05-touch-components',
      title: 'Touchscreen Controller Components',
    };
  }
  if (relPath.startsWith('src/utils/') || /^src\/[^/]+$/.test(relPath)) {
    return {
      order: 2,
      slug: '02-app-shell-and-utils',
      title: 'App Shell, Orchestrators & Utilities',
    };
  }
  return {
    order: 6,
    slug: '06-other',
    title: 'Other Source Files',
  };
}

function splitGroupByMaxLines(group, maxLines) {
  const files = group.files;
  const totalLines = files.reduce((sum, f) => sum + f.lineCount, 0);

  if (files.length <= 1 || totalLines <= maxLines) {
    return [
      {
        fileName: `${group.slug}.md`,
        title: group.title,
        files,
        lineCount: totalLines,
      },
    ];
  }

  const buckets = [];
  let currentFiles = [];
  let currentLines = 0;

  for (const file of files) {
    if (currentFiles.length > 0 && currentLines + file.lineCount > maxLines) {
      buckets.push({ files: currentFiles, lineCount: currentLines });
      currentFiles = [];
      currentLines = 0;
    }
    currentFiles.push(file);
    currentLines += file.lineCount;
  }

  if (currentFiles.length > 0) {
    buckets.push({ files: currentFiles, lineCount: currentLines });
  }

  if (buckets.length === 1) {
    return [
      {
        fileName: `${group.slug}.md`,
        title: group.title,
        files: buckets[0].files,
        lineCount: buckets[0].lineCount,
      },
    ];
  }

  return buckets.map((bucket, idx) => ({
    fileName: `${group.slug}-part${idx + 1}.md`,
    title: `${group.title} (Part ${idx + 1}/${buckets.length})`,
    files: bucket.files,
    lineCount: bucket.lineCount,
  }));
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
  const generatedAt = new Date().toISOString();

  let totalLines = 0;
  let totalRedactions = 0;

  const processedFiles = results.map((file) => {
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
    const section = `## \`${file.relPath}\`\n\n${fence}${lang}\n${body}${fence}`;
    return {
      ...file,
      lineCount,
      section,
    };
  });

  const combinedHeader = [
    `# Codebase Context: ${projectName}`,
    '',
    `- **Generated:** ${generatedAt}`,
    `- **Included files:** ${processedFiles.length}`,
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

  const combinedOutput = `${combinedHeader}${processedFiles.map((f) => f.section).join('\n\n')}\n`;
  const totalApproxTokens = Math.ceil(combinedOutput.length / 4);

  if (opts.stdout) {
    process.stdout.write(combinedOutput);
  } else if (opts.single) {
    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    fs.writeFileSync(opts.out, combinedOutput, 'utf8');
    console.log(
      `Exported ${processedFiles.length} files (${totalLines} lines, ~${totalApproxTokens.toLocaleString()} tokens)`
    );
    if (opts.redact && totalRedactions > 0) {
      console.log(
        `Redacted ${totalRedactions} hardcoded secret value(s) for safety (pass --no-redact to keep).`
      );
    }
    console.log(`Output: ${opts.out}`);
    if (skipped.length > 0) {
      console.log(`Skipped ${skipped.length} non-code/excluded files:`);
      for (const s of skipped) console.log(`  - ${s}`);
    }
  } else {
    const groupMap = new Map();
    for (const file of processedFiles) {
      const meta = getGroupForFile(file.relPath);
      if (!groupMap.has(meta.slug)) {
        groupMap.set(meta.slug, { ...meta, files: [] });
      }
      groupMap.get(meta.slug).files.push(file);
    }

    const sortedGroups = Array.from(groupMap.values()).sort((a, b) => a.order - b.order);
    const chunks = [];
    for (const group of sortedGroups) {
      chunks.push(...splitGroupByMaxLines(group, opts.maxLines));
    }

    fs.mkdirSync(opts.out, { recursive: true });
    for (const existing of fs.readdirSync(opts.out, { withFileTypes: true })) {
      if (existing.isFile() && existing.name.endsWith('.md')) {
        fs.unlinkSync(path.join(opts.out, existing.name));
      }
    }

    const writtenSummaries = [];

    for (const chunk of chunks) {
      const chunkBody = chunk.files.map((f) => f.section).join('\n\n');
      const approxTokensDraft = Math.ceil(chunkBody.length / 4);
      const chunkHeader = [
        `# Codebase Context: ${projectName} — ${chunk.title}`,
        '',
        `- **Generated:** ${generatedAt}`,
        `- **Files in this part:** ${chunk.files.length}`,
        `- **Source lines:** ${chunk.lineCount}`,
        `- **Included files:** ${chunk.files.map((f) => `\`${f.relPath}\``).join(', ')}`,
        '',
        '---',
        '',
      ].join('\n');

      const chunkOutput = `${chunkHeader}${chunkBody}\n`;
      const chunkTokens = Math.max(approxTokensDraft, Math.ceil(chunkOutput.length / 4));
      const chunkPath = path.join(opts.out, chunk.fileName);
      fs.writeFileSync(chunkPath, chunkOutput, 'utf8');

      writtenSummaries.push({
        fileName: chunk.fileName,
        title: chunk.title,
        fileCount: chunk.files.length,
        lineCount: chunk.lineCount,
        approxTokens: chunkTokens,
      });
    }

    const tableRows = writtenSummaries.map(
      (s) =>
        `| \`${s.fileName}\` | ${s.title} | ${s.fileCount} | ${s.lineCount} | ~${s.approxTokens.toLocaleString()} |`
    );

    const overviewOutput = [
      `# Codebase Context Overview: ${projectName}`,
      '',
      `- **Generated:** ${generatedAt}`,
      `- **Included source files:** ${processedFiles.length}`,
      `- **Total source lines:** ${totalLines}`,
      `- **Total approx tokens:** ~${totalApproxTokens.toLocaleString()}`,
      `- **Chunk files:** ${writtenSummaries.length + 1} (including \`00-overview.md\`)`,
      '',
      '## Context Files',
      '',
      '| File | Section | Source Files | Lines | ~Tokens |',
      '| --- | --- | ---: | ---: | ---: |',
      ...tableRows,
      '',
      '## Project Structure',
      '',
      '```text',
      tree,
      '```',
      '',
    ].join('\n');

    fs.writeFileSync(path.join(opts.out, '00-overview.md'), overviewOutput, 'utf8');

    console.log(
      `Exported ${processedFiles.length} files (${totalLines} lines, ~${totalApproxTokens.toLocaleString()} tokens) into ${writtenSummaries.length + 1} markdown files:`
    );
    console.log(`  - 00-overview.md (index & project tree)`);
    for (const s of writtenSummaries) {
      console.log(
        `  - ${s.fileName} (${s.fileCount} files, ${s.lineCount} lines, ~${s.approxTokens.toLocaleString()} tokens)`
      );
    }
    if (opts.redact && totalRedactions > 0) {
      console.log(
        `Redacted ${totalRedactions} hardcoded secret value(s) for safety (pass --no-redact to keep).`
      );
    }
    console.log(`Output directory: ${opts.out}`);
    if (skipped.length > 0) {
      console.log(`Skipped ${skipped.length} non-code/excluded files:`);
      for (const s of skipped) console.log(`  - ${s}`);
    }
  }

  if (opts.clip) {
    const ok = copyToClipboard(combinedOutput);
    console.error(ok ? 'Copied context to clipboard.' : 'Warning: Could not copy to clipboard.');
  }
}

main();
