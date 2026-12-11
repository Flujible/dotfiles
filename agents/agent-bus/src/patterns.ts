const GLOB_CHARS = /[*?]/;

export function normalisePattern(input: string): string {
  const pattern = input.trim().replace(/^\.\//, '').replace(/\/{2,}/g, '/').replace(/\/$/, '');
  if (!pattern) throw new Error('Path is empty');
  if (pattern.startsWith('/')) throw new Error(`Path must be relative to the repo root: ${input}`);
  if (pattern.split('/').includes('..')) throw new Error(`Path must not contain "..": ${input}`);
  return pattern;
}

function isGlob(pattern: string): boolean {
  return GLOB_CHARS.test(pattern);
}

function literalPrefix(pattern: string): string {
  const index = pattern.search(GLOB_CHARS);
  return index === -1 ? pattern : pattern.slice(0, index);
}

function isWithin(path: string, dir: string): boolean {
  return path === dir || path.startsWith(`${dir}/`);
}

function globToRegExp(glob: string): RegExp {
  let source = '';
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i];
    if (char === '*' && glob[i + 1] === '*') {
      i++;
      if (glob[i + 1] === '/') {
        i++;
        source += '(?:.*/)?';
      } else {
        source += '.*';
      }
    } else if (char === '*') {
      source += '[^/]*';
    } else if (char === '?') {
      source += '[^/]';
    } else {
      source += char?.replace(/[.+^${}()|[\]\\]/g, '\\$&') ?? '';
    }
  }
  return new RegExp(`^${source}$`);
}

/** A literal pattern covers that path and everything beneath it; `*`, `**` and `?` are globs. */
export function matchesPattern(path: string, pattern: string): boolean {
  return isGlob(pattern) ? globToRegExp(pattern).test(path) : isWithin(path, pattern);
}

function literalOverlapsGlob(literal: string, glob: string): boolean {
  const prefix = literalPrefix(glob);
  if (isWithin(prefix, literal)) return true;
  if (!literal.startsWith(prefix)) return false;
  if (glob.includes('**')) return true;
  const globSegments = glob.split('/');
  const literalSegments = literal.split('/');
  if (globSegments.length < literalSegments.length) return false;
  return globToRegExp(globSegments.slice(0, literalSegments.length).join('/')).test(literal);
}

/** Conservative: may report an overlap between two globs that match no common path, never misses one. */
export function patternsOverlap(a: string, b: string): boolean {
  if (!isGlob(a) && !isGlob(b)) return isWithin(a, b) || isWithin(b, a);
  if (!isGlob(a)) return literalOverlapsGlob(a, b);
  if (!isGlob(b)) return literalOverlapsGlob(b, a);
  const prefixA = literalPrefix(a);
  const prefixB = literalPrefix(b);
  return prefixA.startsWith(prefixB) || prefixB.startsWith(prefixA);
}
