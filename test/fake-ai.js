// Máy chủ giả lập API của Claude, ChatGPT và Gemini. Trả lần lượt các câu trả lời cho trước và ghi lại yêu cầu nhận được.

import { createServer } from 'node:http';

export const reply = (fields) => ({ action: 'reply', message: '', run_level: 'all', read_files: [], proposals: [], files: [], ...fields });

function claudeStream(res, text, stop = 'end_turn') {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const event = (data) => res.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
  const usage = { input_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 40, output_tokens: 1 };
  event({ type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'gia', content: [], stop_reason: null, stop_sequence: null, usage } });
  event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
  event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });
  event({ type: 'content_block_stop', index: 0 });
  event({ type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 20 } });
  event({ type: 'message_stop' });
  res.end();
}

const json = (res, body, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));

// Mỗi phần tử của replies: đối tượng trả lời, chuỗi thô, { status } để báo lỗi, { stop } để dừng bất thường, { hang: true } để treo, thêm delay để trả lời chậm.
export async function startFakeAi(t, replies) {
  const requests = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    if (req.method === 'GET') {
      if (req.headers['x-goog-api-key']) return json(res, { models: [{ name: 'models/gemini-x', supportedGenerationMethods: ['generateContent'] }, { name: 'models/embed-x', supportedGenerationMethods: ['embedContent'] }] });
      return json(res, { object: 'list', has_more: false, data: [{ id: 'gpt-cu', created: 1 }, { id: 'gpt-moi', created: 2 }, { id: 'gpt-audio-x', created: 3 }, { id: 'whisper', created: 4 }] });
    }
    requests.push({ url: req.url, headers: req.headers, body: JSON.parse(raw) });
    const next = replies.shift();
    if (next === undefined) return json(res, { error: { type: 'invalid_request_error', message: 'hết câu trả lời giả lập' } }, 400);
    if (next.hang) return undefined;
    if (next.delay) await new Promise((resolve) => setTimeout(resolve, next.delay));
    if (next.status) return json(res, { type: 'error', error: { type: 'x', message: 'chi tiết lỗi sk-bi-mat' } }, next.status);
    const text = typeof next === 'string' ? next : next.stop ? '{"action":' : JSON.stringify(next);

    if (req.url.includes('/v1/messages')) return claudeStream(res, text, next.stop);
    if (req.url.includes('/chat/completions')) {
      return json(res, {
        id: 'c1', object: 'chat.completion', choices: [{ index: 0, finish_reason: next.stop ?? 'stop', message: { role: 'assistant', content: text, refusal: null } }],
        usage: { prompt_tokens: 140, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 40 } },
      });
    }
    return json(res, {
      candidates: [{ finishReason: next.stop ?? 'STOP', content: { role: 'model', parts: [{ text, thoughtSignature: 'chu-ky' }] } }],
      usageMetadata: { promptTokenCount: 140, cachedContentTokenCount: 40, candidatesTokenCount: 15, thoughtsTokenCount: 5 },
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  return { requests, url, host: new URL(url).host };
}

// Biến môi trường trỏ tới máy chủ giả. Xóa mọi key thật để test không bao giờ gọi ra ngoài.
export const fakeEnv = (url) => ({
  ANTHROPIC_BASE_URL: url,
  ANTHROPIC_API_KEY: 'key-gia',
  ANTHROPIC_AUTH_TOKEN: undefined,
  OPENAI_BASE_URL: `${url}/v1`,
  OPENAI_API_KEY: 'key-gia',
  GOOGLE_GEMINI_BASE_URL: url,
  GEMINI_API_KEY: 'key-gia',
  GOOGLE_API_KEY: undefined,
});

export function setEnv(values) {
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}
