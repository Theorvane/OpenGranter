/** Bounded semantic form for the expressions in the immutable owned-storage DDL.
 * This is deliberately not a general SQL equivalence prover: unsupported forms deny.
 */
type Expression = string | readonly Expression[];
const key = (value: Expression): string => JSON.stringify(value);
function junction(operator: string, values: Expression[]): Expression {
  const flat = values.flatMap((value) =>
    Array.isArray(value) && value[0] === operator ? value.slice(1) : [value],
  );
  return [
    operator,
    ...[...new Map(flat.map((value) => [key(value), value])).entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([, value]) => value),
  ];
}
function comparison(operator: string, left: Expression, right: Expression): Expression {
  if (['=', '<>', '!='].includes(operator)) {
    return [
      operator === '!=' ? '<>' : operator,
      ...[left, right].sort((a, b) => key(a).localeCompare(key(b))),
    ];
  }
  if (operator === '<' || operator === '<=') return [operator === '<' ? '>' : '>=', right, left];
  return [operator, left, right];
}

export function migrationExpression(sql: string): string {
  if (sql.length > 8192) throw new Error('Unsupported migration expression');
  const tokens: string[] = [];
  const lexer =
    /\s+|'(?:[^']|'')*'|::|>=|<=|<>|!=|[a-zA-Z_][a-zA-Z_0-9]*|[0-9]+(?:\.[0-9]+)?|[()[\],.=<>~]/gy;
  let offset = 0;
  while (offset < sql.length) {
    lexer.lastIndex = offset;
    const match = lexer.exec(sql);
    if (!match) throw new Error('Unsupported migration expression');
    offset = lexer.lastIndex;
    if (!/^\s/u.test(match[0]))
      tokens.push(match[0].startsWith("'") ? match[0] : match[0].toLowerCase());
  }
  if (tokens.length > 1024) throw new Error('Unsupported migration expression');
  let position = 0;
  let depth = 0;
  const peek = () => tokens[position];
  const take = (expected: string) => {
    if (tokens[position++] !== expected) throw new Error('Unsupported migration expression');
  };
  const numeric = (value: string) =>
    value
      .replace(/^0+(?=\d)/u, '')
      .replace(/(\.\d*?)0+$/u, '$1')
      .replace(/\.$/u, '');
  function atom(): Expression {
    if (++depth > 64) throw new Error('Unsupported migration expression');
    let value: Expression;
    const token = tokens[position++];
    if (token === '(') {
      value = expression();
      take(')');
    } else if (token === 'not') {
      value = ['not', atom()];
    } else if (token === 'array') {
      take('[');
      const values: Expression[] = [];
      do {
        values.push(expression());
        if (peek() !== ',') break;
        position++;
      } while (position < tokens.length);
      take(']');
      value = ['array', ...values];
    } else if (token?.startsWith("'")) {
      value = ['text', token.slice(1, -1).replaceAll("''", "'")];
    } else if (token && /^[0-9]/u.test(token)) {
      value = ['number', numeric(token)];
    } else if (token === 'true' || token === 'false' || token === 'null') {
      value = [token];
    } else if (token && /^[a-z_][a-z_0-9]*$/u.test(token)) {
      let identifier = token;
      if (token === 'pg_catalog' && peek() === '.') {
        position++;
        identifier = tokens[position++] ?? '';
      }
      if (peek() === '(') {
        if (!['length', 'jsonb_typeof'].includes(identifier))
          throw new Error('Unsupported migration expression');
        position++;
        value = [identifier, expression()];
        take(')');
      } else value = ['column', identifier];
    } else throw new Error('Unsupported migration expression');
    while (peek() === '::') {
      position++;
      const type = tokens[position++];
      if (!type || !['text', 'bigint', 'integer', 'numeric', 'boolean'].includes(type))
        throw new Error('Unsupported migration expression');
      if (peek() === '[') {
        position++;
        take(']');
        if (type !== 'text') throw new Error('Unsupported migration expression');
        if (Array.isArray(value) && value[0] === 'text' && typeof value[1] === 'string') {
          const literal = value[1];
          if (!/^\{[a-z_,]+\}$/u.test(literal)) throw new Error('Unsupported migration expression');
          value = [
            'array',
            ...literal
              .slice(1, -1)
              .split(',')
              .map((entry) => ['text', entry]),
          ];
        } else if (!Array.isArray(value) || value[0] !== 'array')
          throw new Error('Unsupported migration expression');
      } else if (Array.isArray(value) && value[0] === 'text' && typeof value[1] === 'string') {
        const literal = value[1];
        if (
          ['bigint', 'integer', 'numeric'].includes(type) &&
          /^[0-9]+(?:\.[0-9]+)?$/u.test(literal)
        )
          value = ['number', numeric(literal)];
        else if (type === 'boolean' && ['true', 'false'].includes(literal)) value = [literal];
        else if (type !== 'text') throw new Error('Unsupported migration expression');
      } else if (
        !(
          Array.isArray(value) &&
          ((value[0] === 'number' && ['bigint', 'integer', 'numeric'].includes(type)) ||
            (value[0] === 'true' && type === 'boolean') ||
            (value[0] === 'false' && type === 'boolean') ||
            value[0] === 'null')
        )
      ) {
        // Never erase casts of columns/functions: they can change comparison semantics.
        value = ['cast', type, value];
      }
    }
    depth--;
    return value;
  }
  function predicate(): Expression {
    const left = atom();
    const operator = peek();
    if (operator === 'between') {
      position++;
      const lower = atom();
      take('and');
      return junction('and', [comparison('>=', left, lower), comparison('<=', left, atom())]);
    }
    if (operator === 'is') {
      position++;
      const negate = peek() === 'not';
      if (negate) position++;
      take('null');
      return [negate ? 'not-null' : 'null-test', left];
    }
    if (operator === 'in') {
      position++;
      take('(');
      const entries: Expression[] = [];
      do {
        entries.push(atom());
        if (peek() !== ',') break;
        position++;
      } while (position < tokens.length);
      take(')');
      return junction(
        'or',
        entries.map((entry) => comparison('=', left, entry)),
      );
    }
    if (operator && ['=', '<>', '!=', '>', '>=', '<', '<=', '~'].includes(operator)) {
      position++;
      if (operator === '=' && peek() === 'any') {
        position++;
        take('(');
        const array = atom();
        take(')');
        if (!Array.isArray(array) || array[0] !== 'array')
          throw new Error('Unsupported migration expression');
        return junction(
          'or',
          array.slice(1).map((entry) => comparison('=', left, entry)),
        );
      }
      return comparison(operator, left, atom());
    }
    return left;
  }
  function conjunction(): Expression {
    const values = [predicate()];
    while (peek() === 'and') {
      position++;
      values.push(predicate());
    }
    return values.length === 1 ? (values[0] as Expression) : junction('and', values);
  }
  function expression(): Expression {
    const values = [conjunction()];
    while (peek() === 'or') {
      position++;
      values.push(conjunction());
    }
    return values.length === 1 ? (values[0] as Expression) : junction('or', values);
  }
  const result = expression();
  if (position !== tokens.length) throw new Error('Unsupported migration expression');
  return key(result);
}
