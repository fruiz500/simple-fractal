// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — custom formula compiler.
// Turns a readable formula such as  z^3 - 0.75*z + c  into GLSL for one
// iteration step. It uses "dual numbers": every sub-expression carries its
// value AND its derivative with respect to c, and the chain rule combines
// them. The derivative dz/dc feeds the edge glow (distance estimate) and the
// 3D lighting, so those stay correct for any formula you type.
'use strict';

(function (SF) {
  const FUNCS = ['sin', 'cos', 'tan', 'exp', 'log', 'sqrt', 'sinh', 'cosh', 'conj'];
  const ALIASES = { ln: 'log', csin: 'sin', ccos: 'cos', cexp: 'exp', clog: 'log', csinh: 'sinh', ccosh: 'cosh' };

  function tokenize(src) {
    const toks = [];
    const re = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_]\w*)|(\*\*|[-+*/^(),]))/y;
    let pos = 0;
    while (pos < src.length) {
      if (/^\s*$/.test(src.slice(pos))) break;
      re.lastIndex = pos;
      const m = re.exec(src);
      if (!m) throw new Error(`Unexpected character "${src.slice(pos).trim()[0]}".`);
      if (m[1] !== undefined) toks.push({ t: 'num', v: parseFloat(m[1]) });
      else if (m[2] !== undefined) toks.push({ t: 'id', v: m[2] });
      else toks.push({ t: 'op', v: m[3] === '**' ? '^' : m[3] });
      pos = re.lastIndex;
    }
    return toks;
  }

  // Recursive-descent parser. Precedence: + -  <  * / (and implicit 2z)  <  unary -  <  ^ (right-assoc)
  function parse(src) {
    const toks = tokenize(src);
    let i = 0;
    const peek = () => toks[i];
    const isOp = (v) => peek() && peek().t === 'op' && peek().v === v;
    const expect = (v) => {
      if (!isOp(v)) throw new Error(`Expected "${v}".`);
      i++;
    };
    const startsPrimary = () => {
      const t = peek();
      return t && (t.t === 'num' || t.t === 'id' || (t.t === 'op' && t.v === '('));
    };

    function expr() {
      let a = term();
      while (isOp('+') || isOp('-')) {
        const op = toks[i++].v;
        a = { k: 'bin', op, a, b: term() };
      }
      return a;
    }
    function term() {
      let a = unary();
      for (;;) {
        if (isOp('*') || isOp('/')) {
          const op = toks[i++].v;
          a = { k: 'bin', op, a, b: unary() };
        } else if (startsPrimary()) {
          a = { k: 'bin', op: '*', a, b: power() }; // implicit multiplication: 2z, z(z+1)
        } else break;
      }
      return a;
    }
    function unary() {
      if (isOp('-')) { i++; return { k: 'neg', a: unary() }; }
      if (isOp('+')) { i++; return unary(); }
      return power();
    }
    function power() {
      const base = primary();
      if (isOp('^')) { i++; return { k: 'pow', a: base, b: unary() }; }
      return base;
    }
    function primary() {
      const t = peek();
      if (!t) throw new Error('The formula ends too early.');
      if (t.t === 'num') { i++; return { k: 'num', v: t.v }; }
      if (t.t === 'op' && t.v === '(') {
        i++;
        const e = expr();
        expect(')');
        return e;
      }
      if (t.t === 'id') {
        i++;
        let name = t.v;
        const lower = name.toLowerCase();
        if (ALIASES[lower]) name = ALIASES[lower];
        if (name === 'cpow') {
          expect('(');
          const a = expr();
          expect(',');
          const b = expr();
          expect(')');
          return { k: 'pow', a, b };
        }
        if (FUNCS.includes(name.toLowerCase())) {
          expect('(');
          const a = expr();
          expect(')');
          return { k: 'call', f: name.toLowerCase(), a };
        }
        if (name === 'z' || name === 'c' || name === 'i') return { k: 'var', v: name };
        if (lower === 'pi') return { k: 'num', v: Math.PI };
        if (name === 'e') return { k: 'num', v: Math.E };
        throw new Error(`Unknown name "${t.v}". Use z, c, i, pi, e and the functions ${FUNCS.join(', ')}.`);
      }
      throw new Error(`Unexpected "${t.v}".`);
    }

    const tree = expr();
    if (i < toks.length) throw new Error(`Unexpected "${toks[i].v}" after the end of the formula.`);
    return tree;
  }

  // Evaluate a subtree that is a plain real constant (no z, c or i). Returns null otherwise.
  function constEval(n) {
    switch (n.k) {
      case 'num': return n.v;
      case 'neg': { const a = constEval(n.a); return a === null ? null : -a; }
      case 'bin': {
        const a = constEval(n.a), b = constEval(n.b);
        if (a === null || b === null) return null;
        return n.op === '+' ? a + b : n.op === '-' ? a - b : n.op === '*' ? a * b : a / b;
      }
      case 'pow': {
        const a = constEval(n.a), b = constEval(n.b);
        return (a === null || b === null || (a < 0 && !Number.isInteger(b))) ? null : Math.pow(a, b);
      }
      default: return null;
    }
  }

  function glslFloat(v) {
    if (!Number.isFinite(v)) throw new Error('A constant in the formula is not a finite number.');
    let s = String(v);
    if (!/[.eE]/.test(s)) s += '.0';
    return s;
  }

  function generate(tree) {
    const lines = [];
    let n = 0;
    // Each value is { v: GLSL expr, d: GLSL expr or null (derivative is zero) }.
    const tmp = (v, d) => {
      const k = n++;
      lines.push(`vec2 _v${k} = ${v};`);
      if (d !== null) lines.push(`vec2 _d${k} = ${d};`);
      return { v: `_v${k}`, d: d === null ? null : `_d${k}` };
    };
    const add = (a, b, sign) => {
      if (a === null && b === null) return null;
      if (a === null) return sign === '-' ? `-(${b})` : b;
      if (b === null) return a;
      return `${a} ${sign} ${b}`;
    };

    function gen(nd) {
      switch (nd.k) {
        case 'num': return { v: `vec2(${glslFloat(nd.v)}, 0.0)`, d: null };
        case 'var':
          if (nd.v === 'z') return { v: 'z', d: 'dz' };
          if (nd.v === 'c') return { v: 'c', d: 'vec2(1.0, 0.0)' };
          return { v: 'vec2(0.0, 1.0)', d: null };
        case 'neg': {
          const a = gen(nd.a);
          return tmp(`-(${a.v})`, a.d === null ? null : `-(${a.d})`);
        }
        case 'bin': {
          const a = gen(nd.a), b = gen(nd.b);
          if (nd.op === '+' || nd.op === '-') return tmp(`${a.v} ${nd.op} ${b.v}`, add(a.d, b.d, nd.op));
          if (nd.op === '*') {
            const d = add(a.d === null ? null : `cmul(${a.d}, ${b.v})`, b.d === null ? null : `cmul(${a.v}, ${b.d})`, '+');
            return tmp(`cmul(${a.v}, ${b.v})`, d);
          }
          // Quotient rule: (a/b)' = (a' − q·b') / b with q = a/b
          const q = tmp(`cdiv(${a.v}, ${b.v})`, null);
          let d = null;
          if (a.d !== null || b.d !== null) {
            const num = add(a.d, b.d === null ? null : `cmul(${q.v}, ${b.d})`, '-');
            d = `cdiv(${num}, ${b.v})`;
          }
          return tmp(q.v, d);
        }
        case 'pow': {
          const a = gen(nd.a);
          const k = constEval(nd.b);
          if (k !== null) {
            if (Number.isInteger(k) && k >= 0 && k <= 12) {
              if (k === 0) return { v: 'vec2(1.0, 0.0)', d: null };
              // Repeated multiplication: exact, and no branch cut.
              const pw = [null, a.v];
              for (let j = 2; j <= k; j++) pw[j] = tmp(`cmul(${pw[j - 1]}, ${a.v})`, null).v;
              const d = a.d === null ? null : (k === 1 ? a.d : `${glslFloat(k)} * cmul(${pw[k - 1]}, ${a.d})`);
              return tmp(pw[k], d);
            }
            const v = tmp(`cpow(${a.v}, ${glslFloat(k)})`, null);
            const d = a.d === null ? null : `${glslFloat(k)} * cmul(cpow(${a.v}, ${glslFloat(k - 1)}), ${a.d})`;
            return tmp(v.v, d);
          }
          // General power a^b = exp(b·log a)
          return gen({ k: 'call', f: 'exp', a: { k: 'bin', op: '*', a: nd.b, b: { k: 'call', f: 'log', a: nd.a } } });
        }
        case 'call': {
          const a = gen(nd.a);
          const chain = (fp) => (a.d === null ? null : `cmul(${fp}, ${a.d})`);
          switch (nd.f) {
            case 'sin': return tmp(`csin(${a.v})`, chain(`ccos(${a.v})`));
            case 'cos': return tmp(`ccos(${a.v})`, chain(`-csin(${a.v})`));
            case 'sinh': return tmp(`csinh(${a.v})`, chain(`ccosh(${a.v})`));
            case 'cosh': return tmp(`ccosh(${a.v})`, chain(`csinh(${a.v})`));
            case 'exp': { const v = tmp(`cexp(${a.v})`, null); return tmp(v.v, chain(v.v)); }
            case 'log': return tmp(`clog(${a.v})`, a.d === null ? null : `cdiv(${a.d}, ${a.v})`);
            case 'sqrt': {
              const v = tmp(`cpow(${a.v}, 0.5)`, null);
              return tmp(v.v, a.d === null ? null : `cdiv(0.5 * ${a.d}, ${v.v})`);
            }
            case 'tan': {
              const cs = tmp(`ccos(${a.v})`, null);
              return tmp(`cdiv(csin(${a.v}), ${cs.v})`, a.d === null ? null : `cdiv(${a.d}, cmul(${cs.v}, ${cs.v}))`);
            }
            case 'conj': return tmp(`conj(${a.v})`, a.d === null ? null : `conj(${a.d})`);
          }
        }
      }
      throw new Error('Internal formula error.');
    }

    const out = gen(tree);
    lines.push(`dz = ${out.d === null ? 'vec2(0.0)' : out.d};`);
    lines.push(`z = ${out.v};`);
    return lines.join('\n');
  }

  // Public: formula text -> { ok, glsl } or { ok:false, error }
  SF.formulaToGLSL = function (raw) {
    let src = (raw || '').trim();
    if (src.includes('=')) src = src.slice(src.lastIndexOf('=') + 1).trim();
    if (!src) return { ok: false, error: 'The formula is empty.' };
    try {
      const body = generate(parse(src));
      return { ok: true, glsl: `// Generated from: ${src.replace(/\n/g, ' ')}\n${body}` };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  };
})(window.SF);
