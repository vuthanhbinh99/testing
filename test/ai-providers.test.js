import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explainAiError, findProvider, PROVIDERS } from '../src/ai/providers.js';
import { fakeEnv, setEnv, startFakeAi } from './fake-ai.js';

const schema = { type: 'object', properties: {}, required: [], additionalProperties: false };

for (const id of Object.keys(PROVIDERS)) {
  test(`${id}: gửi nhiều lượt, giữ lịch sử, đếm token, báo đúng máy chủ`, async (t) => {
    const ai = await startFakeAi(t, ['{"a":1}', '{"b":2}']);
    setEnv(fakeEnv(ai.url));
    const client = await PROVIDERS[id].connect();
    assert.equal(client.host, ai.host);
    const talk = client.converse({ model: 'model-x', system: 'HE-THONG', schema });
    const first = await talk.send('câu một');
    assert.deepEqual(first, { text: '{"a":1}', usage: { input: 140, cached: 40, output: 20 } });
    assert.equal((await talk.send('câu hai')).text, '{"b":2}');

    const [one, two] = ai.requests.map((request) => JSON.stringify(request.body));
    assert.match(one, /HE-THONG/);
    assert.match(one, /additionalProperties/);
    for (const part of ['câu một', 'câu hai', '{\\"a\\":1}']) assert.ok(two.includes(part), part);
    if (id === 'gemini') assert.match(two, /chu-ky/);
  });

  test(`${id}: gửi lỗi thì câu đó không nằm lại trong lịch sử`, async (t) => {
    const ai = await startFakeAi(t, [{ status: 400 }, '{}']);
    setEnv(fakeEnv(ai.url));
    const talk = (await PROVIDERS[id].connect()).converse({ model: 'm', system: 's', schema });
    await assert.rejects(talk.send('câu hỏng'));
    await talk.send('câu tốt');
    assert.doesNotMatch(JSON.stringify(ai.requests[1].body), /câu hỏng/);
  });

  test(`${id}: lỗi và câu trả lời bị cắt được giải thích, không lộ key`, async (t) => {
    const cut = { claude: 'max_tokens', chatgpt: 'length', gemini: 'MAX_TOKENS' }[id];
    const ai = await startFakeAi(t, [{ status: 401 }, { status: 404 }, { stop: cut }]);
    setEnv(fakeEnv(ai.url));
    const talk = (await PROVIDERS[id].connect()).converse({ model: 'm', system: 's', schema });
    const failure = async () => explainAiError(await talk.send('x').then(() => assert.fail(), (error) => error), PROVIDERS[id]);
    const denied = await failure();
    assert.match(denied, /không chấp nhận key/);
    assert.doesNotMatch(denied, /bi-mat/);
    assert.match(await failure(), /không có model này/);
    assert.match(await failure(), /quá dài/);
  });
}

test('danh sách model chỉ gồm model trò chuyện được', async (t) => {
  const ai = await startFakeAi(t, []);
  setEnv(fakeEnv(ai.url));
  assert.deepEqual(await (await PROVIDERS.chatgpt.connect()).listModels(), ['gpt-moi', 'gpt-cu']);
  assert.deepEqual(await (await PROVIDERS.gemini.connect()).listModels(), ['gemini-x']);
});

test('chưa có key hoặc mất mạng thì báo rõ', async () => {
  setEnv({ ...fakeEnv('http://127.0.0.1:9'), OPENAI_API_KEY: undefined, GEMINI_API_KEY: undefined });
  await assert.rejects(PROVIDERS.chatgpt.connect(), /OPENAI_API_KEY/);
  await assert.rejects(PROVIDERS.gemini.connect(), /GEMINI_API_KEY/);
  const talk = (await PROVIDERS.claude.connect()).converse({ model: 'm', system: 's', schema });
  const error = await talk.send('x').then(() => assert.fail(), (e) => e);
  assert.match(explainAiError(error, PROVIDERS.claude), /Không kết nối được/);
});

test('nhận tên gọi khác của từng hãng', () => {
  assert.deepEqual(['Claude', 'openai', 'google', 'abc'].map(findProvider), ['claude', 'chatgpt', 'gemini', null]);
});
