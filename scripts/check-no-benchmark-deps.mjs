import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const srcDir = path.join(root, 'src');
const forbiddenRoots = [path.join(root, 'benchmark'), path.join(root, 'tools')];
const extensions = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      out.push(...walk(full));
    } else if (extensions.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

function collectSpecifiers(source, fileName) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const specs = [];
  function visit(node) {
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      specs.push(node.argument.literal.text);
    } else if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      specs.push(node.moduleSpecifier.text);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
      specs.push(node.moduleReference.expression.text);
    } else if (ts.isCallExpression(node)) {
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if ((isRequire || isDynamicImport) && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) {
        specs.push(node.arguments[0].text);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return specs;
}

function resolveLocal(spec, fromFile) {
  let base = null;
  if (spec.startsWith('.')) base = path.resolve(path.dirname(fromFile), spec);
  else if (spec.startsWith('@/')) base = path.resolve(srcDir, spec.slice(2));
  if (!base) return null;
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.json`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return path.resolve(candidate);
  }
  return path.resolve(base);
}

const violations = [];
for (const file of walk(srcDir)) {
  const source = fs.readFileSync(file, 'utf8');
  for (const spec of collectSpecifiers(source, file)) {
    if (/^(benchmark|tools)(\/|$)/.test(spec) || (spec.startsWith('.') && /(^|[/\\])(benchmark|tools)[/\\]/.test(spec))) {
      violations.push(`${path.relative(root, file)} -> ${spec}`);
      continue;
    }
    const resolved = resolveLocal(spec, file);
    if (resolved && forbiddenRoots.some(dir => resolved === dir || resolved.startsWith(dir + path.sep))) {
      violations.push(`${path.relative(root, file)} -> ${spec} (${path.relative(root, resolved)})`);
    }
  }
}

if (violations.length > 0) {
  console.error('Reverse dependency check failed: src/ must not import benchmark/ or tools/.');
  for (const v of violations) console.error(`  ${v}`);
  process.exit(1);
}
console.log('OK: no imports from benchmark/ or tools/ in src/.');
