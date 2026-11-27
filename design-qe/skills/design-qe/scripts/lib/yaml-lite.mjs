// Reads the small YAML subset used by DESIGN.md frontmatter: nested maps of
// scalars, comments, quoted or bare values. Lists and multi-line strings are
// not supported; lines it cannot read are returned in `skipped` so the caller
// can show them instead of silently dropping them.

export function parseYamlLite(text) {
  const root = {};
  const stack = [{ indent: -1, node: root }];
  const skipped = [];

  text.split(/\r?\n/).forEach((rawLine, index) => {
    const line = stripComment(rawLine);
    if (!line.trim()) return;

    const indent = line.length - line.trimStart().length;
    const match = line.trim().match(/^("[^"]+"|'[^']+'|[^:]+?)\s*:\s*(.*)$/);
    if (!match) {
      skipped.push({ line: index + 1, text: rawLine.trim() });
      return;
    }

    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    const parent = stack[stack.length - 1].node;
    const key = unquote(match[1].trim());
    const rawValue = match[2].trim();

    if (rawValue === '') {
      parent[key] = {};
      stack.push({ indent, node: parent[key] });
    } else {
      parent[key] = readScalar(rawValue);
    }
  });

  return { data: root, skipped };
}

function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function readScalar(value) {
  if (/^(".*"|'.*')$/.test(value)) return unquote(value);
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return value;
}

function unquote(value) {
  return value.replace(/^(["'])(.*)\1$/, '$2');
}
