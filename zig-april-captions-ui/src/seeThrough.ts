// CSS `opacity` would fade the text too. Instead, every stylesheet rule that sets a background
// colour gets a copy scoped to `.see-through`, with that colour mixed toward transparent by
// `--bg-alpha`. Text and borders keep their full colour.

const STYLE_ID = 'see-through-backgrounds';
const SCOPE = ':is(.see-through, .see-through *)';

function resolve(selector: string, parent: string | null): string {
  if (!parent) return selector;
  return selector.includes('&') ? selector.split('&').join(`:is(${parent})`) : `:is(${parent}) ${selector}`;
}

function emit(selector: string, style: CSSStyleDeclaration, out: string[]) {
  const bg = style.getPropertyValue('background-color').trim();
  if (!bg || bg === 'transparent' || selector.includes('::') || selector.includes('see-through')) return;
  out.push(
    `${SCOPE}:is(${selector}) { background-color: color-mix(in srgb, ${bg} calc(var(--bg-alpha) * 100%), transparent); }`
  );
}

function collect(rules: CSSRuleList, parent: string | null, out: string[]) {
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSKeyframesRule) continue;
    if (rule instanceof CSSStyleRule) {
      const selector = resolve(rule.selectorText, parent);
      emit(selector, rule.style, out);
      collect(rule.cssRules, selector, out);
    } else if (rule instanceof CSSMediaRule || rule instanceof CSSSupportsRule) {
      const inner: string[] = [];
      collect(rule.cssRules, parent, inner);
      if (inner.length) {
        const at = rule instanceof CSSMediaRule ? 'media' : 'supports';
        out.push(`@${at} ${rule.conditionText} {\n${inner.join('\n')}\n}`);
      }
    } else if ('cssRules' in rule) {
      // @layer blocks: flatten, so the copies stay unlayered and win over Tailwind's layers.
      collect((rule as CSSGroupingRule).cssRules, parent, out);
    } else if ('style' in rule && parent) {
      // Declarations nested directly under a parent rule (CSSNestedDeclarations).
      emit(parent, (rule as CSSStyleRule).style, out);
    }
  }
}

export function applySeeThroughStyles() {
  const out: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    if ((sheet.ownerNode as HTMLElement | null)?.id === STYLE_ID) continue;
    try {
      collect(sheet.cssRules, null, out);
    } catch {
      // cross-origin sheet: skip
    }
  }
  let el = document.getElementById(STYLE_ID);
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = out.join('\n');
}
