/**
 * 前端轻量 Markdown 渲染器的安全/格式回归测试。
 * 不依赖浏览器：在 vm 沙箱中加载 frontend/js/markdown.js。
 */
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(HERE, '..', '..', 'frontend', 'js', 'markdown.js'), 'utf8');
const sandbox = {window: {}};
vm.runInNewContext(source, sandbox, {filename: 'markdown.js'});
const md = sandbox.window.HCMarkdown;

let pass = 0;
let fail = 0;
const check = (name, ok, detail) => {
  if (ok) {
    pass++;
    console.log('PASS', name);
  } else {
    fail++;
    console.log('FAIL', name, detail || '');
  }
};

const script = md.render('<script>alert(1)</script>');
check('HTML 标签被转义', script.includes('&lt;script&gt;') && !script.includes('<script>'), script);

const image = md.render('<img src=x onerror=alert(1)>');
check('事件属性被转义', !image.includes('<img') && image.includes('&lt;img'), image);

const bold = md.render('这是 **重点** 和 *斜体*');
check('粗体/斜体', bold.includes('<strong>重点</strong>') && bold.includes('<em>斜体</em>'), bold);

const code = md.render('```html\n<script>x</script>\n```');
check('代码块内容被转义', code.includes('<pre class="md-code">') &&
  code.includes('&lt;script&gt;') && !code.includes('<script>x'), code);

const inlineCode = md.render('`**not bold**` 和 **bold**');
check('行内代码优先', inlineCode.includes('<code>**not bold**</code>') &&
  inlineCode.includes('<strong>bold</strong>'), inlineCode);

const safeLink = md.render('[官网](https://example.com/a?x=1&y=2)');
check('https 链接可点击', safeLink.includes('href="https://example.com/a?x=1&amp;y=2"') &&
  safeLink.includes('rel="noopener noreferrer"'), safeLink);

const badLink = md.render('[点我](javascript:alert(1))');
check('javascript 链接不生成 a 标签', !badLink.includes('<a ') && badLink.includes('[点我]'), badLink);

const list = md.render('- 第一项\n- 第二项\n\n1. 有序\n2. 第二');
check('无序/有序列表', list.includes('<ul><li>第一项</li><li>第二项</li></ul>') &&
  list.includes('<ol><li>有序</li><li>第二</li></ol>'), list);

const quote = md.render('> 引用 **内容**');
check('引用块', quote.includes('<blockquote>引用 <strong>内容</strong></blockquote>'), quote);

const lineBreak = md.render('第一行\n第二行');
check('普通换行保留', lineBreak.includes('第一行<br>第二行'), lineBreak);

const heading = md.render('## 标题');
check('标题', heading.includes('<h2>标题</h2>'), heading);

console.log('\n结果:', pass, '/', pass + fail);
process.exit(fail ? 1 : 0);
