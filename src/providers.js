export function compatibleProvider({ baseUrl, apiKey, model, thinking, fetch: request = globalThis.fetch }) {
  if (!baseUrl || !model) throw new Error('模型适配器需要 baseUrl 和 model。');
  const url = new URL(baseUrl);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('模型服务 URL 无效。');
  }
  url.pathname = url.pathname.replace(/\/+$/, '') + '/chat/completions';
  return {
    async complete({ messages, tools }) {
      const response = await request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(apiKey && { Authorization: 'Bearer ' + apiKey }) },
        body: JSON.stringify({ model, messages, ...(tools.length && { tools }), ...(thinking && { thinking }) }),
        signal: AbortSignal.timeout(90_000),
      });
      if (!response.ok) throw new Error('模型服务返回 HTTP ' + response.status);
      const { choices } = await response.json();
      const message = choices?.[0]?.message;
      if (!message || (typeof message.content !== 'string' && !message.tool_calls?.length)) {
        throw new Error('模型服务返回了无效消息。');
      }
      return {
        role: 'assistant',
        content: message.content ?? null,
        ...(message.tool_calls?.length && { tool_calls: message.tool_calls }),
        ...(typeof message.reasoning_content === 'string' && { reasoning_content: message.reasoning_content }),
      };
    },
  };
}

export function demoProvider() {
  const call = (id, name, args) => ({
    role: 'assistant', content: null,
    tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
  });
  return {
    async complete({ messages }) {
      const result = messages.at(-1);
      if (result.role === 'user') {
        return call('demo-plan', 'update_plan', { items: [{ title: '生成演示文档', status: 'in_progress' }] });
      }
      if (result.tool_call_id === 'demo-plan') {
        return call('demo-edit', 'propose_file', { path: 'harness-demo.md', content: '# Local Harness\n\n这份文件通过人工审批生成。\n' });
      }
      if (result.tool_call_id === 'demo-edit') {
        const { ok } = JSON.parse(result.content);
        return call('demo-finish-' + ok, 'update_plan', {
          items: [{ title: '生成演示文档', status: ok ? 'done' : 'pending' }],
        });
      }
      return {
        role: 'assistant',
        content: result.tool_call_id === 'demo-finish-true' ? '演示文档已写入。' : '演示文档没有写入。',
      };
    },
  };
}
