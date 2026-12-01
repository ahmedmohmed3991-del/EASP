// Convert known interface copy, preserving source formatting and stable business keys.
const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const root = path.join(__dirname, '..');
const dictionary = JSON.parse(fs.readFileSync(path.join(root, 'src/locales/ar.json'), 'utf8'));
for (const name of ['App.jsx', 'pages/LoginPage.jsx', 'pages/SecureChatPage.jsx', 'pages/DocumentDlpPage.jsx', 'pages/IncidentDeskPage.jsx']) {
  const file = path.join(root, 'src', name), source = fs.readFileSync(file, 'utf8');
  const ast = parser.parse(source, { sourceType: 'module', plugins: ['jsx'] });
  const edits = [];
  traverse(ast, {
    JSXText(p) {
      const value = p.node.value.trim().replace(/\s+/g, ' ');
      if (dictionary[value]) edits.push({ start: p.node.start, end: p.node.end, text: `{t(${JSON.stringify(value)})}` });
    },
    StringLiteral(p) {
      if (!dictionary[p.node.value]) return;
      if (p.parent.type === 'JSXAttribute' && ['placeholder', 'title', 'aria-label'].includes(p.parent.name.name))
        edits.push({ start: p.node.start, end: p.node.end, text: `{t(${JSON.stringify(p.node.value)})}` });
      else if (p.parent.type === 'ConditionalExpression' && ['consequent', 'alternate'].includes(p.key) && p.findParent(parent => parent.type === 'JSXExpressionContainer'))
        edits.push({ start: p.node.start, end: p.node.end, text: `t(${JSON.stringify(p.node.value)})` });
    }
  });
  let result = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  if (result !== source) fs.writeFileSync(file, result);
}
