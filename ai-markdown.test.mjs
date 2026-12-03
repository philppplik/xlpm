import assert from 'node:assert/strict';
import test from 'node:test';
import {renderMarkdown} from './public/ai-markdown-src.js';

test('renders formatted AI replies without executing untrusted markup or loading remote media',()=>{
  const html=renderMarkdown('# Test\n\n- **Fett**\n- [Dokumentation](https://xlpm.de/documentation)\n\n    <script>x()</script>\n\n<img src="x" onerror="alert(1)">\n\n![Bild](https://example.test/t.png) [unsicher](javascript:alert(1))');
  assert.match(html,/<h1>Test<\/h1>/);
  assert.match(html,/<strong>Fett<\/strong>/);
  assert.match(html,/rel="noopener noreferrer"/);
  assert.doesNotMatch(html,/<(?:img|script)(?:\s|>)/);
  assert.doesNotMatch(html,/href="javascript:/i);
});
