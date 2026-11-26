/**
 * RAG 召回/引用准确率评测集。
 * 默认只评测检索；EVAL_CHAT=1 时额外调用 /ai/chat 评测回答引用准确率。
 *
 * 指标：
 * - Recall@1/3/5：期望文档是否出现在前 k 条
 * - MRR：期望文档排名倒数均值
 * - Citation precision@5：引用切片中属于期望文档的比例
 * - Citation accuracy：回答引用中包含期望文档的问题比例（EVAL_CHAT=1）
 *
 * 环境变量：
 * BASE=https://... REQUIRE_MODEL=1 EVAL_CHAT=1
 * MIN_RECALL_AT_5=0.8 MIN_PRECISION=0.4
 * RAG_EVAL_REPORT=/path/report.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const REQUIRE_MODEL = process.env.REQUIRE_MODEL === '1';
const EVAL_CHAT = process.env.EVAL_CHAT === '1';
const MIN_RECALL_AT_5 = Number(process.env.MIN_RECALL_AT_5 || 0.8);
const MIN_PRECISION = Number(process.env.MIN_PRECISION || 0.4);
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const dataset = JSON.parse(readFileSync(resolve(SCRIPT_DIR, 'rag-eval-dataset.json'), 'utf8'));
const suffix = Date.now();
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

async function api(method, path, token, body) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + '/api/v1' + path, {
    method, headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function uploadMarkdown(token, kbId, document) {
  const form = new FormData();
  form.append('file', new Blob([document.content], { type: 'text/markdown' }), document.file);
  form.append('title', document.title);
  const res = await fetch(BASE + '/api/v1/ai/kbs/' + kbId + '/documents', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token },
    body: form
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function waitReady(token, kbId, documentId) {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    const res = await api('GET', '/ai/kbs/' + kbId + '/documents', token);
    const document = (res.json?.data || []).find((item) => String(item.id) === String(documentId));
    if (document?.status === 'READY') return document;
    if (document?.status === 'FAILED') throw new Error(document.errorMessage || 'ingestion failed');
    await sleep(1200);
  }
  throw new Error('document ingestion timeout');
}

function rankOf(citations, expected) {
  const index = (citations || []).findIndex((citation) => citation.title === expected);
  return index < 0 ? 0 : index + 1;
}

function precision(citations, expected) {
  if (!citations?.length) return 0;
  return citations.filter((citation) => citation.title === expected).length / citations.length;
}

const login = await api('POST', '/auth/login', null, {
  account: process.env.ADMIN_ACCOUNT || 'demo001',
  password: process.env.ADMIN_PASSWORD || 'demo123456'
});
if (login.json?.code !== 0) throw new Error('admin login failed: ' + JSON.stringify(login.json));
const token = login.json.data.accessToken;

let kbId = null;
const report = {
  generatedAt: new Date().toISOString(),
  dataset: 'rag-eval-dataset.json',
  queries: [],
  summary: null
};

try {
  const created = await api('POST', '/ai/kbs', token, {
    name: 'RAG 评测集 ' + suffix,
    description: '自动评测临时知识库',
    visibility: 'PRIVATE',
    scope: 'GLOBAL'
  });
  if (created.json?.code !== 0) throw new Error('create KB failed: ' + JSON.stringify(created.json));
  kbId = created.json.data.id;

  const readyDocs = [];
  for (const document of dataset.documents) {
    const uploaded = await uploadMarkdown(token, kbId, document);
    if (uploaded.json?.code !== 0) {
      throw new Error('upload failed: ' + document.file + ' ' + JSON.stringify(uploaded.json));
    }
    readyDocs.push(await waitReady(token, kbId, uploaded.json.data.id));
  }
  console.log('知识库就绪：' + readyDocs.length + ' 个文档');

  let hit1 = 0;
  let hit3 = 0;
  let hit5 = 0;
  let mrr = 0;
  let precisionSum = 0;
  let citationHits = 0;
  for (let i = 0; i < dataset.queries.length; i += 1) {
    const item = dataset.queries[i];
    const search = await api('POST', '/ai/kbs/' + kbId + '/search-test', token, {
      query: item.query
    });
    const citations = search.json?.data || [];
    const rank = rankOf(citations, item.expected);
    const p = precision(citations, item.expected);
    if (rank === 1) hit1 += 1;
    if (rank > 0 && rank <= 3) hit3 += 1;
    if (rank > 0 && rank <= 5) hit5 += 1;
    mrr += rank > 0 ? 1 / rank : 0;
    precisionSum += p;

    let chatHit = null;
    if (EVAL_CHAT) {
      const evalConversation = await api('POST', '/ai/conversations', token,
        { title: 'RAG Eval ' + i });
      const chat = await api('POST', '/ai/chat', token, {
        sessionId: evalConversation.json?.data?.id,
        message: item.query
      });
      const chatCitations = chat.json?.data?.citations || [];
      chatHit = rankOf(chatCitations, item.expected) > 0;
      if (chatHit) citationHits += 1;
      if (REQUIRE_MODEL && chat.json?.data?.modelAvailable !== true) {
        throw new Error('real model required but unavailable for query: ' + item.query);
      }
    }
    report.queries.push({
      query: item.query,
      expected: item.expected,
      rank,
      precision: Number(p.toFixed(4)),
      citationAccuracy: chatHit,
      topTitles: citations.map((citation) => citation.title)
    });
    console.log(
      (rank > 0 ? 'HIT@' + rank : 'MISS') + '  p=' + p.toFixed(2) +
      '  ' + item.query + '  ->  ' + item.expected +
      (chatHit == null ? '' : '  chat=' + (chatHit ? 'hit' : 'miss')));
  }

  const count = dataset.queries.length;
  const summary = {
    queries: count,
    recallAt1: Number((hit1 / count).toFixed(4)),
    recallAt3: Number((hit3 / count).toFixed(4)),
    recallAt5: Number((hit5 / count).toFixed(4)),
    mrr: Number((mrr / count).toFixed(4)),
    citationPrecisionAt5: Number((precisionSum / count).toFixed(4)),
    chatCitationAccuracy: EVAL_CHAT ? Number((citationHits / count).toFixed(4)) : null
  };
  report.summary = summary;

  const usage = await api('GET', '/ai/usage?days=1', token);
  const usageItems = usage.json?.data?.items || [];
  console.log('\nEmbedding 用量已统计：' +
    (usageItems.length ? JSON.stringify(usageItems[0]) : '未返回数据'));

  console.log('\n========== RAG 评测结果 ==========');
  console.log(JSON.stringify(summary, null, 2));
  if (process.env.RAG_EVAL_REPORT) {
    writeFileSync(process.env.RAG_EVAL_REPORT, JSON.stringify(report, null, 2));
    console.log('报告已写入：' + process.env.RAG_EVAL_REPORT);
  }

  if (summary.recallAt5 < MIN_RECALL_AT_5) {
    throw new Error('Recall@5 ' + summary.recallAt5 + ' 低于阈值 ' + MIN_RECALL_AT_5);
  }
  if (summary.citationPrecisionAt5 < MIN_PRECISION) {
    throw new Error('Citation precision ' + summary.citationPrecisionAt5 + ' 低于阈值 ' + MIN_PRECISION);
  }
  if (!usageItems.some((item) => item.type === 'EMBEDDING' && Number(item.inputTokens) > 0)) {
    throw new Error('Embedding 用量未记录');
  }
} finally {
  if (kbId != null) {
    await api('DELETE', '/ai/kbs/' + kbId, token).catch(() => null);
  }
}
