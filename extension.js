const vscode = require('vscode');

/**
 * Comment syntax per VS Code languageId.
 * line   -> array of line-comment prefixes, e.g. ['//']
 * block  -> array of [start, end] pairs, e.g. [['/*','*'+'/']]
 */
const LANGUAGE_COMMENTS = {
  javascript:        { line: ['//'], block: [['/*', '*/']] },
  javascriptreact:   { line: ['//'], block: [['/*', '*/']] },
  typescript:        { line: ['//'], block: [['/*', '*/']] },
  typescriptreact:   { line: ['//'], block: [['/*', '*/']] },
  json:              { line: [],     block: [] }, // JSON has no real comments
  jsonc:             { line: ['//'], block: [['/*', '*/']] },
  c:                 { line: ['//'], block: [['/*', '*/']] },
  cpp:               { line: ['//'], block: [['/*', '*/']] },
  csharp:            { line: ['//'], block: [['/*', '*/']] },
  java:              { line: ['//'], block: [['/*', '*/']] },
  go:                { line: ['//'], block: [['/*', '*/']] },
  rust:              { line: ['//'], block: [['/*', '*/']] },
  swift:             { line: ['//'], block: [['/*', '*/']] },
  kotlin:            { line: ['//'], block: [['/*', '*/']] },
  dart:              { line: ['//'], block: [['/*', '*/']] },
  scala:             { line: ['//'], block: [['/*', '*/']] },
  php:               { line: ['//', '#'], block: [['/*', '*/']] },
  css:               { line: [],     block: [['/*', '*/']] },
  scss:              { line: ['//'], block: [['/*', '*/']] },
  less:              { line: ['//'], block: [['/*', '*/']] },
  html:              { line: [],     block: [['<!--', '-->']] },
  xml:               { line: [],     block: [['<!--', '-->']] },
  vue:               { line: ['//'], block: [['/*', '*/'], ['<!--', '-->']] },
  markdown:          { line: [],     block: [['<!--', '-->']] },
  python:            { line: ['#'],  block: [] },
  ruby:              { line: ['#'],  block: [['=begin', '=end']] },
  perl:              { line: ['#'],  block: [] },
  r:                 { line: ['#'],  block: [] },
  shellscript:       { line: ['#'],  block: [] },
  yaml:              { line: ['#'],  block: [] },
  dockerfile:        { line: ['#'],  block: [] },
  makefile:          { line: ['#'],  block: [] },
  powershell:        { line: ['#'],  block: [['<#', '#>']] },
  sql:               { line: ['--'], block: [['/*', '*/']] },
  lua:               { line: ['--'], block: [['--[[', ']]']] },
  vb:                { line: ["'"],  block: [] },
  ini:               { line: [';', '#'], block: [] },
};

// Fallback map by file extension, used if languageId isn't recognized.
const EXTENSION_FALLBACK = {
  '.js': 'javascript', '.jsx': 'javascriptreact', '.ts': 'typescript', '.tsx': 'typescriptreact',
  '.c': 'c', '.h': 'c', '.cpp': 'cpp', '.hpp': 'cpp', '.cs': 'csharp', '.java': 'java',
  '.go': 'go', '.rs': 'rust', '.swift': 'swift', '.kt': 'kotlin', '.dart': 'dart', '.scala': 'scala',
  '.php': 'php', '.css': 'css', '.scss': 'scss', '.less': 'less', '.html': 'html', '.htm': 'html',
  '.xml': 'xml', '.vue': 'vue', '.md': 'markdown', '.py': 'python', '.rb': 'ruby', '.pl': 'perl',
  '.r': 'r', '.sh': 'shellscript', '.bash': 'shellscript', '.yml': 'yaml', '.yaml': 'yaml',
  '.ps1': 'powershell', '.sql': 'sql', '.lua': 'lua', '.vb': 'vb', '.ini': 'ini',
};

function resolveLanguageConfig(languageId, fileName) {
  if (LANGUAGE_COMMENTS[languageId]) return LANGUAGE_COMMENTS[languageId];
  const dot = fileName.lastIndexOf('.');
  if (dot !== -1) {
    const ext = fileName.slice(dot).toLowerCase();
    const mapped = EXTENSION_FALLBACK[ext];
    if (mapped && LANGUAGE_COMMENTS[mapped]) return LANGUAGE_COMMENTS[mapped];
  }
  // Generic default: most C-style languages use // and /* */
  return { line: ['//'], block: [['/*', '*/']] };
}

/**
 * Strips comments from `text` while leaving strings, code, and everything
 * else untouched. Walks the text once, tracking whether we're inside a
 * string literal, a line comment, or a block comment, so that comment
 * tokens found *inside strings* are never treated as real comments.
 */
function stripComments(text, config) {
  const { line: lineTokens = [], block: blockTokens = [] } = config;
  const n = text.length;
  let out = '';
  let i = 0;

  // Preserve a leading shebang line untouched (e.g. #!/usr/bin/env node)
  if (text.startsWith('#!')) {
    const nl = text.indexOf('\n');
    const end = nl === -1 ? n : nl + 1;
    out += text.slice(0, end);
    i = end;
  }

  while (i < n) {
    const ch = text[i];

    // --- String literals: copy verbatim, respecting escapes ---
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      out += ch;
      i++;
      while (i < n) {
        const c = text[i];
        if (c === '\\' && i + 1 < n) {
          out += c + text[i + 1];
          i += 2;
          continue;
        }
        out += c;
        i++;
        if (c === quote) break;
      }
      continue;
    }

    // --- Block comments ---
    let matchedBlock = null;
    for (const pair of blockTokens) {
      if (text.startsWith(pair[0], i)) { matchedBlock = pair; break; }
    }
    if (matchedBlock) {
      const closeIdx = text.indexOf(matchedBlock[1], i + matchedBlock[0].length);
      if (closeIdx === -1) {
        i = n; // unterminated block comment: drop the rest
      } else {
        // Preserve newlines inside the removed block so line numbers
        // elsewhere in the file (and any remaining diagnostics) don't shift.
        const removed = text.slice(i, closeIdx + matchedBlock[1].length);
        const newlineCount = (removed.match(/\n/g) || []).length;
        out += '\n'.repeat(newlineCount);
        i = closeIdx + matchedBlock[1].length;
      }
      continue;
    }

    // --- Line comments ---
    let matchedLine = null;
    for (const tok of lineTokens) {
      if (text.startsWith(tok, i)) { matchedLine = tok; break; }
    }
    if (matchedLine) {
      let nl = text.indexOf('\n', i);
      if (nl === -1) nl = n;
      i = nl; // stop right before the newline; loop copies it next pass
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

/**
 * Removes now-empty lines that previously contained ONLY a comment
 * (i.e. lines that are now pure whitespace), so the result doesn't
 * fill up with blank lines. Lines that had code *and* a trailing
 * comment keep their code and just lose the comment.
 */
function collapseCommentOnlyBlankLines(original, stripped) {
  const origLines = original.split('\n');
  const newLines = stripped.split('\n');
  const result = [];
  for (let idx = 0; idx < newLines.length; idx++) {
    const wasNonBlank = idx < origLines.length && origLines[idx].trim().length > 0;
    const isNowBlank = newLines[idx].trim().length === 0;
    if (wasNonBlank && isNowBlank) {
      continue; // this line was a comment-only line; drop it entirely
    }
    result.push(newLines[idx].replace(/[ \t]+$/, '')); // trim trailing whitespace left behind
  }
  return result.join('\n');
}

function removeComments(text, languageId, fileName) {
  const config = resolveLanguageConfig(languageId, fileName || '');
  const stripped = stripComments(text, config);
  return collapseCommentOnlyBlankLines(text, stripped);
}

function activate(context) {
  const removeFromFile = vscode.commands.registerCommand('commentSweep.removeFromFile', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage('Comment Sweep: no active editor.');
      return;
    }
    const doc = editor.document;
    const fullRange = new vscode.Range(
      doc.positionAt(0),
      doc.positionAt(doc.getText().length)
    );
    const original = doc.getText();
    const cleaned = removeComments(original, doc.languageId, doc.fileName);

    if (cleaned === original) {
      vscode.window.showInformationMessage('Comment Sweep: no comments found.');
      return;
    }

    await editor.edit(editBuilder => {
      editBuilder.replace(fullRange, cleaned);
    });
    vscode.window.showInformationMessage('Comment Sweep: comments removed.');
  });

  const removeFromSelection = vscode.commands.registerCommand('commentSweep.removeFromSelection', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage('Comment Sweep: no active editor.');
      return;
    }
    const doc = editor.document;
    const selections = editor.selections.filter(sel => !sel.isEmpty);
    if (selections.length === 0) {
      vscode.window.showWarningMessage('Comment Sweep: no text selected.');
      return;
    }

    await editor.edit(editBuilder => {
      for (const sel of selections) {
        const original = doc.getText(sel);
        const cleaned = removeComments(original, doc.languageId, doc.fileName);
        editBuilder.replace(sel, cleaned);
      }
    });
    vscode.window.showInformationMessage('Comment Sweep: comments removed from selection.');
  });

  context.subscriptions.push(removeFromFile, removeFromSelection);
}

function deactivate() {}

module.exports = { activate, deactivate, removeComments, stripComments, resolveLanguageConfig };
