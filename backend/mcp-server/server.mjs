#!/usr/bin/env node
/**
 * HelloChat 本地 MCP 工具服务（stdio）。
 *
 * 只暴露无副作用、只读的工具，避免把文件系统、邮件、Shell 等高风险能力交给模型。
 * stdout 是 MCP JSON-RPC 通道，日志必须写 stderr。
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const server = new McpServer({
  name: 'hellochat-tools',
  version: '1.0.0'
});

server.registerTool('clock_now', {
  title: '当前时间',
  description: '获取指定 IANA 时区的当前日期和时间。默认使用 Asia/Shanghai。',
  inputSchema: {
    timezone: z.string().max(64).optional().describe('IANA 时区，例如 Asia/Shanghai')
  },
  annotations: { readOnlyHint: true, openWorldHint: false }
}, async ({ timezone }) => {
  const zone = timezone || 'Asia/Shanghai';
  try {
    const now = new Date();
    const text = new Intl.DateTimeFormat('zh-CN', {
      timeZone: zone,
      dateStyle: 'full',
      timeStyle: 'long'
    }).format(now);
    return { content: [{ type: 'text', text: `${zone}：${text}（ISO ${now.toISOString()}）` }] };
  } catch {
    return {
      isError: true,
      content: [{ type: 'text', text: `无效的时区：${zone}` }]
    };
  }
});

server.registerTool('calculator', {
  title: '安全计算器',
  description: '计算只含数字、括号和 + - * / % 的算术表达式，返回精确结果。不要用它处理文本。',
  inputSchema: {
    expression: z.string().min(1).max(200).describe('算术表达式，例如 (12+8)*3/5')
  },
  annotations: { readOnlyHint: true, openWorldHint: false }
}, async ({ expression }) => {
  try {
    const value = evaluateArithmetic(expression);
    return { content: [{ type: 'text', text: `${expression} = ${formatNumber(value)}` }] };
  } catch (error) {
    return {
      isError: true,
      content: [{ type: 'text', text: `计算失败：${error instanceof Error ? error.message : String(error)}` }]
    };
  }
});

server.registerTool('server_stats', {
  title: 'MCP 服务状态',
  description: '读取 HelloChat MCP 工具服务的运行时长、内存和 Node.js 版本，用于连通性诊断。',
  inputSchema: {},
  annotations: { readOnlyHint: true, openWorldHint: false }
}, async () => {
  const memory = process.memoryUsage();
  const uptime = Math.floor(process.uptime());
  return {
    content: [{
      type: 'text',
      text: [
        `服务状态：hellochat-tools 1.0.0`,
        `Node.js：${process.version}`,
        `运行时长：${uptime} 秒`,
        `RSS：${(memory.rss / 1024 / 1024).toFixed(1)} MB`,
        `Heap：${(memory.heapUsed / 1024 / 1024).toFixed(1)} MB`
      ].join('\n')
    }]
  };
});

function evaluateArithmetic(input) {
  if (!/^[\d+\-*/%().\s]+$/.test(input)) {
    throw new Error('表达式只能包含数字、括号、空格和 + - * / %');
  }
  let index = 0;
  const text = input;

  function skipSpaces() {
    while (index < text.length && /\s/.test(text[index])) index += 1;
  }

  function parseExpression() {
    let value = parseTerm();
    while (true) {
      skipSpaces();
      const op = text[index];
      if (op !== '+' && op !== '-') break;
      index += 1;
      const right = parseTerm();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  }

  function parseTerm() {
    let value = parseFactor();
    while (true) {
      skipSpaces();
      const op = text[index];
      if (op !== '*' && op !== '/' && op !== '%') break;
      index += 1;
      const right = parseFactor();
      if ((op === '/' || op === '%') && right === 0) {
        throw new Error('除数不能为 0');
      }
      if (op === '*') value *= right;
      else if (op === '/') value /= right;
      else value %= right;
    }
    return value;
  }

  function parseFactor() {
    skipSpaces();
    if (text[index] === '+') {
      index += 1;
      return parseFactor();
    }
    if (text[index] === '-') {
      index += 1;
      return -parseFactor();
    }
    if (text[index] === '(') {
      index += 1;
      const value = parseExpression();
      skipSpaces();
      if (text[index] !== ')') throw new Error('括号不匹配');
      index += 1;
      return value;
    }
    const start = index;
    while (index < text.length && /[\d.]/.test(text[index])) index += 1;
    if (start === index) throw new Error('缺少数字');
    const value = Number(text.slice(start, index));
    if (!Number.isFinite(value)) throw new Error('数字不合法');
    return value;
  }

  const result = parseExpression();
  skipSpaces();
  if (index !== text.length) throw new Error('表达式包含无法识别的内容');
  if (!Number.isFinite(result)) throw new Error('结果不是有限数字');
  return result;
}

function formatNumber(value) {
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toPrecision(12)));
}

const transport = new StdioServerTransport();
await server.connect(transport);
console.error('hellochat-tools MCP server started (stdio)');

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    try {
      await server.close();
    } finally {
      process.exit(0);
    }
  });
}
