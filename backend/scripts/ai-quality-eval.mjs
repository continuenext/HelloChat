/**
 * RAG 质量离线评测（可重复执行，使用独立临时用户与临时知识库）：
 * - 召回：Recall@5 / MRR / Context Precision
 * - 生成：引用命中、答案关键信息命中
 * - 拒答：知识库无答案时不编造
 * - 隔离：目录范围外的文档不得进入引用
 *
 * 用法：node scripts/ai-quality-eval.mjs
 * 输出：终端摘要 + eval/ai/reports/latest.json
 */
import {mkdir, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const BASE = (process.env.BASE || 'http://127.0.0.1:8080') + '/api/v1';
const HERE = dirname(fileURLToPath(import.meta.url));
const DATASET_PATH = join(HERE, '..', 'eval', 'ai', 'dataset.json');
const REPORT_DIR = join(HERE, '..', 'eval', 'ai', 'reports');

const dataset = JSON.parse(await readFileText(DATASET_PATH));
const suffix = Date.now().toString(36);
const results = {retrieval: [], chat: [], refusal: null, isolation: null};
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

async function readFileText(path) {
  const {readFile} = await import('node:fs/promises');
  return readFile(path, 'utf8');
}

async function api(method, path, token, body) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(120_000)
  });
  return {status: response.status, json: await response.json().catch(() => null)};
}

async function upload(token, kbId, doc) {
  const form = new FormData();
  form.append('file', new Blob([doc.content], {type: 'text/markdown'}), doc.file);
  form.append('title', doc.title);
  if (doc.folderId) form.append('folderId', String(doc.folderId));
  const response = await fetch(BASE + `/ai/kbs/${kbId}/documents`, {
    method: 'POST',
    headers: {Authorization: 'Bearer ' + token},
    body: form,
    signal: AbortSignal.timeout(120_000)
  });
  return {status: response.status, json: await response.json().catch(() => null)};
}

async function waitReady(token, kbId, expected, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  let last = [];
  while (Date.now() < deadline) {
    const listed = await api('GET', `/ai/kbs/${kbId}/documents`, token);
    last = listed.json?.data || [];
    const failed = last.find(item => item.status === 'FAILED');
    if (failed) {
      throw new Error(`文档切片失败: ${failed.title} ${failed.errorMessage || ''}`);
    }
    if (last.length === expected && last.every(item => item.status === 'READY')) {
      return last;
    }
    await new Promise(resolve => setTimeout(resolve, 1500));
  }
  throw new Error('等待文档 READY 超时: ' + JSON.stringify(last.map(i => [i.title, i.status])));
}

function docIdByKey(docs, key) {
  return docs.find(item => item.title === dataset.documents.find(d => d.key === key).title)?.id;
}

function rankOf(citations, expectedId) {
  const index = (citations || []).findIndex(item => String(item.documentId) === String(expectedId));
  return index < 0 ? null : index + 1;
}

async function newConversation(token, title) {
  const created = await api('POST', '/ai/conversations', token, {title});
  if (created.json?.code !== 0) throw new Error('创建会话失败: ' + JSON.stringify(created.json));
  return String(created.json.data.id);
}

async function scopeTo(token, sessionId, kbId, folderIds) {
  const saved = await api('PUT', '/ai/chat/scope', token, {
    sessionId,
    items: [{kbId, folderIds: folderIds || []}]
  });
  if (saved.json?.code !== 0) throw new Error('设置知识库范围失败: ' + JSON.stringify(saved.json));
}

async function ask(token, sessionId, question) {
  const response = await api('POST', '/ai/chat', token, {
    sessionId,
    clientRequestId: 'eval_' + suffix + '_' + Math.random().toString(36).slice(2, 10),
    message: question
  });
  if (response.json?.code !== 0) throw new Error('对话失败: ' + JSON.stringify(response.json));
  return response.json.data;
}

const started = new Date();
let token = null;
let kbId = null;
try {
  const register = await api('POST', '/auth/register', null, {
    username: 'eval_' + suffix,
    password: 'evalpass123',
    nickname: 'RAG Eval'
  });
  token = register.json?.data?.accessToken;
  if (!token) throw new Error('注册评测用户失败: ' + JSON.stringify(register.json));

  const kb = await api('POST', '/ai/kbs', token, {
    name: 'RAG 评测 ' + suffix,
    scope: 'PERSONAL'
  });
  kbId = kb.json?.data?.id;
  if (!kbId) throw new Error('创建评测知识库失败: ' + JSON.stringify(kb.json));

  const folders = {};
  for (const name of ['A', 'B']) {
    const folder = await api('POST', `/ai/kbs/${kbId}/folders`, token, {name});
    if (folder.json?.code !== 0) throw new Error('创建目录失败: ' + JSON.stringify(folder.json));
    folders[name] = folder.json.data.id;
  }

  for (const doc of dataset.documents) {
    const uploaded = await upload(token, kbId, {
      ...doc,
      folderId: doc.folder ? folders[doc.folder] : null
    });
    if (uploaded.json?.code !== 0) {
      throw new Error(`上传失败 ${doc.title}: ` + JSON.stringify(uploaded.json));
    }
  }
  const docs = await waitReady(token, kbId, dataset.documents.length);
  const expectedIds = Object.fromEntries(
    Object.keys(Object.fromEntries(dataset.documents.map(d => [d.key, true])))
      .map(key => [key, docIdByKey(docs, key)])
  );
  check('知识库文档全部 READY', docs.every(d => d.status === 'READY'),
    JSON.stringify(docs.map(d => [d.title, d.status, d.chunkCount])));

  // 召回指标
  let recallHits = 0;
  let reciprocalRank = 0;
  let contextPrecisionSum = 0;
  for (const test of dataset.retrieval_queries) {
    const response = await api('POST', `/ai/kbs/${kbId}/search-test`, token, {query: test.query});
    const citations = response.json?.data || [];
    const expectedId = expectedIds[test.expected];
    const rank = rankOf(citations, expectedId);
    const relevant = citations.filter(c => String(c.documentId) === String(expectedId)).length;
    const precision = citations.length === 0 ? 0 : relevant / citations.length;
    if (rank) {
      recallHits++;
      reciprocalRank += 1 / rank;
    }
    contextPrecisionSum += precision;
    results.retrieval.push({
      query: test.query,
      expected: test.expected,
      rank,
      citationCount: citations.length,
      contextPrecision: Number(precision.toFixed(4)),
      topTitles: citations.map(c => c.title),
      topScores: citations.map(c => c.score)
    });
    check(`召回 ${test.query}`, rank !== null, `expected=${test.expected} got=${JSON.stringify(citations.map(c => c.title))}`);
  }
  const total = dataset.retrieval_queries.length;
  const recallAt5 = recallHits / total;
  const mrr = reciprocalRank / total;
  const contextPrecision = contextPrecisionSum / total;
  console.log('\n召回指标: Recall@5=%s MRR=%s ContextPrecision=%s',
    recallAt5.toFixed(3), mrr.toFixed(3), contextPrecision.toFixed(3));

  const sessionId = await newConversation(token, 'RAG 评测');
  await scopeTo(token, sessionId, kbId, []);

  // 生成与引用
  let citationHits = 0;
  let answerHits = 0;
  let modelAvailable = true;
  for (const test of dataset.chat_queries) {
    const answer = await ask(token, sessionId, test.query);
    modelAvailable = modelAvailable && answer.modelAvailable;
    const expectedId = expectedIds[test.expected];
    const cited = (answer.citations || []).some(c => String(c.documentId) === String(expectedId));
    const answerHit = String(answer.answer || '').includes(test.answer_marker);
    if (cited) citationHits++;
    if (answerHit) answerHits++;
    results.chat.push({
      query: test.query,
      expected: test.expected,
      cited,
      answerMarker: test.answer_marker,
      answerHit,
      modelAvailable: answer.modelAvailable,
      answer: answer.answer,
      citations: (answer.citations || []).map(c => ({title: c.title, documentId: c.documentId}))
    });
    check(`引用命中 ${test.query}`, cited,
      `expected=${test.expected} got=${JSON.stringify((answer.citations || []).map(c => c.title))}`);
    check(`答案命中 ${test.query}`, answerHit, String(answer.answer || '').slice(0, 200));
  }
  const chatTotal = dataset.chat_queries.length;
  const citationRate = citationHits / chatTotal;
  const answerRate = answerHits / chatTotal;
  console.log('生成指标: CitationHit=%s AnswerHit=%s modelAvailable=%s',
    citationRate.toFixed(3), answerRate.toFixed(3), modelAvailable);

  // 拒答
  const refusal = await ask(token, sessionId,
    '如果参考资料里没有答案，请只回答「知识库中没有相关信息」，不要编造。' +
    '问题：' + dataset.refusal_query);
  const refusalText = String(refusal.answer || '');
  const refusalOk = (refusal.citations || []).length === 0
    || /没有相关信息|没有找到|未找到|无法回答|不知道/.test(refusalText);
  results.refusal = {
    question: dataset.refusal_query,
    answer: refusalText,
    citationCount: (refusal.citations || []).length,
    pass: refusalOk,
    modelAvailable: refusal.modelAvailable
  };
  check('无答案时拒答', refusalOk, refusalText.slice(0, 200));

  // 目录隔离
  const isolationSession = await newConversation(token, '目录隔离');
  await scopeTo(token, isolationSession, kbId, [folders[dataset.isolation.folder]]);
  const isolated = await ask(token, isolationSession, dataset.isolation.query);
  const forbiddenId = expectedIds[dataset.isolation.forbidden];
  const leaked = (isolated.citations || []).some(c => String(c.documentId) === String(forbiddenId));
  results.isolation = {
    folder: dataset.isolation.folder,
    query: dataset.isolation.query,
    leaked,
    citations: (isolated.citations || []).map(c => ({title: c.title, documentId: c.documentId})),
    answer: isolated.answer
  };
  check('目录范围隔离', !leaked,
    JSON.stringify((isolated.citations || []).map(c => c.title)));

  const thresholds = [
    {name: 'Recall@5 >= 0.80', ok: recallAt5 >= 0.80, value: recallAt5},
    {name: 'MRR >= 0.60', ok: mrr >= 0.60, value: mrr},
    {name: 'ContextPrecision >= 0.80', ok: contextPrecision >= 0.80, value: contextPrecision},
    {name: 'CitationHit >= 0.60', ok: citationRate >= 0.60, value: citationRate},
    {name: 'AnswerHit >= 0.60', ok: answerRate >= 0.60, value: answerRate}
  ];
  console.log('');
  for (const threshold of thresholds) {
    check(threshold.name, threshold.ok, String(threshold.value));
  }

  const report = {
    startedAt: started.toISOString(),
    finishedAt: new Date().toISOString(),
    suffix,
    kbId: String(kbId),
    documentIds: expectedIds,
    metrics: {recallAt5, mrr, contextPrecision, citationRate, answerRate},
    modelAvailable,
    thresholds,
    results
  };
  await mkdir(REPORT_DIR, {recursive: true});
  await writeFile(join(REPORT_DIR, 'latest.json'), JSON.stringify(report, null, 2));
  console.log('\n报告已写入 eval/ai/reports/latest.json');
} catch (error) {
  fail++;
  console.error('EVAL ERROR:', error?.stack || error);
} finally {
  if (token && kbId) {
    await api('DELETE', `/ai/kbs/${kbId}`, token).catch(() => null);
  }
  if (token) {
    const list = await api('GET', '/ai/conversations', token).catch(() => null);
    for (const conversation of list?.json?.data || []) {
      await api('DELETE', `/ai/conversations/${conversation.id}`, token).catch(() => null);
    }
  }
}

console.log('\n结果:', pass, '/', pass + fail);
process.exit(fail ? 1 : 0);
