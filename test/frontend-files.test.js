import assert from 'node:assert/strict';
import test from 'node:test';
import { checkFile } from '../src/check.js';
import { getLanguage } from '../src/languages.js';
import { RULES } from '../src/rules.js';

const ALL_ENABLED = new Set(RULES.filter((rule) => rule.enabledByDefault !== false).map((rule) => rule.id));

function makeFile(path, text) {
  return {
    path,
    lines: text.split('\n').map((line, i) => ({ number: i + 1, text: line })),
  };
}

test('recognizes Vue, Svelte, HTML, CSS, SCSS, and Less files', () => {
  assert.deepEqual(getLanguage('src/App.vue'), { style: 'sfc' });
  assert.deepEqual(getLanguage('src/Card.svelte'), { style: 'sfc' });
  assert.deepEqual(getLanguage('public/index.html'), { style: 'html' });
  assert.deepEqual(getLanguage('public/page.htm'), { style: 'html' });
  assert.deepEqual(getLanguage('src/app.css'), { style: 'css' });
  assert.deepEqual(getLanguage('src/theme.scss'), { style: 'slash' });
  assert.deepEqual(getLanguage('src/theme.less'), { style: 'slash' });
});

test('flags AI leftovers in Vue, Svelte, HTML, and CSS files', () => {
  const vue = checkFile(
    makeFile(
      'src/App.vue',
      [
        '<template>',
        '  <!-- ... existing code ... -->',
        '  <div>Hello</div>',
        '</template>',
        '<script setup>',
        '// TODO: implement',
        'console.log("debug", user);',
        '</script>',
      ].join('\n'),
    ),
    ALL_ENABLED,
  );
  const svelte = checkFile(
    makeFile(
      'src/Card.svelte',
      [
        '<script>',
        'console.log("debug", props);',
        '</script>',
        '<!-- TODO: implement -->',
        '<div>{props.title}</div>',
      ].join('\n'),
    ),
    ALL_ENABLED,
  );
  const html = checkFile(
    makeFile(
      'index.html',
      [
        '<!doctype html>',
        '<html>',
        '  <!-- ... rest of file ... -->',
        '  <body><h1>Hi</h1></body>',
        '</html>',
      ].join('\n'),
    ),
    ALL_ENABLED,
  );
  const css = checkFile(
    makeFile(
      'src/app.css',
      [
        '/* ... existing styles ... */',
        '.btn { color: red; }',
      ].join('\n'),
    ),
    ALL_ENABLED,
  );

  const rulesOf = (findings) => findings.map((f) => f.rule);
  assert.equal(rulesOf(vue).filter((r) => r === 'placeholder-code').length, 2);
  assert.ok(rulesOf(vue).includes('debug-leftover'));
  assert.ok(rulesOf(svelte).includes('debug-leftover'));
  assert.ok(rulesOf(svelte).includes('placeholder-code'));
  assert.ok(rulesOf(html).includes('placeholder-code'));
  assert.ok(rulesOf(css).includes('placeholder-code'));
});

test('does not false-positive on clean CSS URLs or normal HTML/Vue markup', () => {
  const css = checkFile(
    makeFile(
      'src/app.css',
      [
        '.hero {',
        '  background-image: url("https://example.com/hero.png");',
        '  color: #333;',
        '}',
      ].join('\n'),
    ),
    ALL_ENABLED,
  );
  const vue = checkFile(
    makeFile(
      'src/Clean.vue',
      [
        '<template>',
        '  <a href="https://example.com">Docs</a>',
        '</template>',
        '<script setup>',
        'const label = "https://example.com";',
        '</script>',
      ].join('\n'),
    ),
    ALL_ENABLED,
  );

  assert.equal(css.length, 0);
  assert.equal(vue.length, 0);
});
