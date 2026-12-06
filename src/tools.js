const string = { type: 'string' };
const object = (properties) => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});

export function builtInTools(workspace) {
  return {
    list_files: {
      description: 'List up to 100 entries under a workspace-relative directory. Use "." for the root.',
      parameters: object({ path: string }),
      run: ({ path }) => workspace.list(path),
    },
    read_file: {
      description: 'Read a UTF-8 text file inside the workspace. Output may be truncated.',
      parameters: object({ path: string }),
      run: ({ path }) => workspace.read(path),
    },
    update_plan: {
      description: 'Replace the task plan with a complete list of current steps and their statuses.',
      parameters: object({
        items: {
          type: 'array', maxItems: 20,
          items: object({ title: string, status: { enum: ['pending', 'in_progress', 'done'] } }),
        },
      }),
      run({ items }, { session }) {
        if (!Array.isArray(items) || items.length > 20 || items.some(
          (item) => typeof item?.title !== 'string' || !item.title.trim() || item.title.length > 200
            || !['pending', 'in_progress', 'done'].includes(item.status),
        )) throw new Error('任务计划格式无效。');
        session.plan = items.map(({ title, status }) => ({ title, status }));
        return session.plan;
      },
    },
    propose_file: {
      description: 'Stage the full contents of a UTF-8 file for human approval. This pauses execution.',
      parameters: object({ path: string, content: string }),
      approval: true,
      run: ({ path, content }) => workspace.propose(path, content),
    },
    delegate_readonly: {
      description: 'Ask a read-only helper to explore the workspace and summarize findings in an isolated conversation.',
      parameters: object({ task: string }),
      run({ task }, { delegate }) {
        if (typeof task !== 'string' || !task.trim() || task.length > 4000) throw new Error('子任务格式无效。');
        return delegate(task);
      },
    },
  };
}

export function toolDefinitions(registry) {
  return Object.entries(registry).map(([name, { description, parameters }]) => ({
    type: 'function', function: { name, description, parameters },
  }));
}

export function toolResult(call, result) {
  const content = JSON.stringify(result);
  return {
    role: 'tool', tool_call_id: call.id,
    content: content.length <= 12_000 ? content : JSON.stringify({ truncated: true, preview: content.slice(0, 8_000) }),
  };
}

export function invoke(registry, call, context) {
  const name = call.function.name;
  if (!Object.hasOwn(registry, name)) throw new Error('该工具不可用。');
  const input = JSON.parse(call.function.arguments);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('工具参数必须是对象。');
  return registry[name].run(input, context);
}
