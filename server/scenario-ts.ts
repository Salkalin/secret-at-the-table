export function toTsString(value: string): string {
  // Многострочные строки (>200 символов или с \n) — через template literal,
  // чтобы не было гигантской однострочной простыни с \n
  const hasNewlines = value.includes('\n');
  const isLong = value.length > 200;

  if (hasNewlines || isLong) {
    // Экранируем только обратные кавычки и ${, чтобы не сломать template literal
    const escaped = value
      .replace(/\\/g, '\\\\')
      .replace(/`/g, '\\`')
      .replace(/\$\{/g, '\\${');
    return `\`${escaped}\``;
  }

  // Короткие строки — обычные одинарные кавычки
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
}

export function toTsObject(value: any, indent: number): string {
  const pad = ' '.repeat(indent);
  const padInner = ' '.repeat(indent + 2);

  if (value === null) return 'null';
  if (typeof value === 'string') return toTsString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);

  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const items = value.map(v => padInner + toTsObject(v, indent + 2)).join(',\n');
    return `[\n${items}\n${pad}]`;
  }

  if (typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.length === 0) return '{}';
    const lines = keys.map(k => {
      const key = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? k : `'${k}'`;
      return `${padInner}${key}: ${toTsObject(value[k], indent + 2)}`;
    });
    return `{\n${lines.join(',\n')}\n${pad}}`;
  }

  return 'undefined';
}
