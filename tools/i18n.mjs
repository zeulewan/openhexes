// Keep supplied locales in sync with English source templates and their placeholders.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'espree';

const root = fileURLToPath(new URL('../', import.meta.url));
const languages = ['es', 'pt', 'fr', 'de', 'it'];
const catalogFiles = new Set(['engine/constants.js', 'engine/config.js', 'engine/board.js']);
const templateCalls = new Set(['t', 'tk', 'msg', 'fail']);

function sourceFiles(dir, extension) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(extension))
    .map(entry => join(entry.parentPath, entry.name));
}

function walk(node, visit) {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
  } else if (node?.type) {
    visit(node);
    for (const child of Object.values(node)) walk(child, visit);
  }
}

function extract() {
  const keys = new Set();
  const add = value => {
    if (typeof value === 'string' && /\p{L}/u.test(value)) keys.add(value);
  };
  const addTemplate = node => {
    if (node?.type === 'Literal') add(node.value);
    if (node?.type === 'TemplateLiteral' && !node.expressions.length) add(node.quasis[0].value.cooked);
    if (node?.type === 'ConditionalExpression') {
      addTemplate(node.consequent);
      addTemplate(node.alternate);
    }
  };
  for (const file of [...sourceFiles(join(root, 'js'), '.js'), ...sourceFiles(join(root, 'ios', 'engine'), '.js')]) {
    const sourcePath = relative(root, file).split(sep).join('/');
    if (sourcePath.startsWith('js/i18n/')) continue;
    const catalog = catalogFiles.has(sourcePath.slice(3));
    const ast = parse(readFileSync(file, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
    walk(ast, node => {
      if (node.type === 'CallExpression') {
        const name = node.callee.name;
        if (templateCalls.has(name)) addTemplate(node.arguments[0]);
        if (name === 'log') addTemplate(node.arguments[1]);
      }
      if (catalog && node.type === 'Property' && ['name', 'desc'].includes(node.key.name)) addTemplate(node.value);
    });
  }
  for (const file of sourceFiles(join(root, 'ios', 'OpenHexes'), '.swift')) {
    const source = readFileSync(file, 'utf8');
    for (const [, literal] of source.matchAll(/\bstore\.t\(\s*("(?:[^"\\]|\\.)*")/g)) {
      // Interpolated Swift strings are handled as dynamic values by their caller.
      if (!literal.includes('\\(')) add(JSON.parse(literal));
    }
  }
  return [...keys].sort();
}

const holes = template => [...template.matchAll(/\{(\w+)\}/g)].map(([, name]) => name).sort().join(',');
const dictionary = async language => (await import(pathToFileURL(resolve(root, 'js/i18n', language + '.js')))).default;

const [command, requestedLanguage] = process.argv.slice(2);
const keys = extract();

if (command === 'keys') {
  console.log(JSON.stringify(keys, null, 2));
} else if (command === 'missing' && languages.includes(requestedLanguage)) {
  const messages = await dictionary(requestedLanguage);
  console.log(JSON.stringify(keys.filter(key => !Object.hasOwn(messages, key)), null, 2));
} else if (command === 'check') {
  let errors = 0;
  for (const language of languages) {
    const messages = await dictionary(language);
    const missing = keys.filter(key => !Object.hasOwn(messages, key));
    const broken = Object.entries(messages).filter(([key, value]) => typeof value !== 'string' || holes(key) !== holes(value));
    console.log(`${language}: ${keys.length - missing.length}/${keys.length} templates translated`);
    for (const key of missing) console.error(`  Missing ${JSON.stringify(key)}`);
    for (const [key, value] of broken) console.error(`  Placeholders differ: ${JSON.stringify(key)} → ${JSON.stringify(value)}`);
    errors += missing.length + broken.length;
  }
  if (errors) process.exitCode = 1;
} else {
  console.error('Usage: node tools/i18n.mjs keys | check | missing <language>');
  process.exitCode = 1;
}
