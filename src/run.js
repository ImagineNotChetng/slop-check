// The whole check in one call. The CLI and the GitHub Action both start here.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkCommit, checkFile, hasIgnoreFileMarker, MAX_LINE_LENGTH } from './check.js';
import { enabledRules, isIgnored, loadConfig } from './config.js';
import { parseDiff } from './diff.js';
import { hasGoGeneratedHeader } from './generated.js';
import { defaultBaseRef, findBase, findBaseFromSha, findRepoRoot, getAllFiles, getCommits, getDiffText, readSourceLines, requireCommits } from './git.js';
import { getExtension, getLanguage } from './languages.js';
import { scoreFindings } from './score.js';

// Enough for a licence block and a `//go:build` line ahead of the marker.
const HEADER_LINES = 40;

// The lines to look for a generated-code header in. A Go file a change modifies keeps its
// header above the diff, so it is read from the working tree; a file that is gone from it
// still has the lines the diff added.
function headerLines(root, file) {
  try {
    return readFileSync(join(root, file.path), 'utf8').split('\n', HEADER_LINES);
  } catch {
    return file.lines;
  }
}

function countScannedLines(files) {
  let count = 0;
  for (const file of files) {
    for (const line of file.lines) {
      if (line.text.trim() !== '' && line.text.length <= MAX_LINE_LENGTH) {
        count += 1;
      }
    }
  }
  return count;
}

export function runCheck(options) {
  const root = findRepoRoot(options.cwd);
  const config = options.config || loadConfig(root);
  const enabled = enabledRules(config);
  const isChecked = (path) => !isIgnored(path, config) && getLanguage(path) !== null;

  let base = null;
  let baseMissing = false;
  let files;
  let commits = [];

  if (options.mode === 'all') {
    files = getAllFiles(root, isChecked);
  } else if (options.mode === 'staged') {
    files = parseDiff(getDiffText(root, { mode: 'staged' })).filter((file) => isChecked(file.path));
  } else {
    requireCommits(root);
    if (options.baseSha) {
      base = findBaseFromSha(root, options.baseSha);
    } else if (options.ref) {
      base = findBase(root, options.ref);
    } else {
      const detected = defaultBaseRef(root);
      if (detected === null) {
        baseMissing = true;
      } else {
        base = findBase(root, detected);
      }
    }
    const diffText = getDiffText(root, { mode: 'branch', base: base ? base.sha : null });
    files = parseDiff(diffText).filter((file) => isChecked(file.path));
    commits = base ? getCommits(root, base.sha) : [];
  }

  // A generated Go file or a file with a file-ignore marker is identified by its
  // contents, not by its path, so the full file is read first.
  const checkedFiles = [];
  for (const file of files) {
    const sourceLines = options.mode === 'all'
      ? null
      : readSourceLines(root, file.path, options.mode === 'staged');
    const fullLines = sourceLines || file.lines;
    if (getExtension(file.path) === 'go') {
      const header = options.mode === 'all' ? file.lines : (sourceLines ? sourceLines.slice(0, HEADER_LINES) : headerLines(root, file));
      if (hasGoGeneratedHeader(header)) {
        continue;
      }
    }
    if (hasIgnoreFileMarker(fullLines)) {
      continue;
    }
    checkedFiles.push({ ...file, sourceLines });
  }

  const findings = [];
  for (const file of checkedFiles) {
    findings.push(...checkFile(file, enabled));
  }
  for (const commit of commits) {
    findings.push(...checkCommit(commit, enabled));
  }

  const addedLines = countScannedLines(checkedFiles);
  const score = scoreFindings(findings, addedLines);
  return {
    base: base ? base.name : null,
    baseMissing,
    mode: options.mode,
    files: checkedFiles.length,
    addedLines,
    findings,
    score: score.score,
    label: score.label,
    color: score.color,
  };
}
