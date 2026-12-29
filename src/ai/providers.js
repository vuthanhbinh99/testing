// Kết nối Claude, ChatGPT và Gemini qua thư viện chính thức của từng hãng.
//
// Mỗi hãng cung cấp cùng một giao diện:
//   connect()  -> { host, listModels(), converse({ model, system, schema }) }
//   converse() -> { send(text, signal) -> { text, usage } }, tự giữ lịch sử của cuộc trò chuyện
// Key luôn lấy từ biến môi trường. Tool không lưu và không in key.

const MAX_OUTPUT_TOKENS = 32_000;

export class AiError extends Error {}

const STOP_MESSAGES = {
  length: 'Câu trả lời của AI quá dài nên bị cắt. Hãy yêu cầu ít test hơn mỗi lần.',
  refusal: 'AI từ chối yêu cầu này. Hãy diễn đạt lại hoặc đổi model bằng lệnh /ai.',
  invalid: 'AI không trả lời đúng định dạng. Hãy thử lại hoặc đổi model bằng lệnh /ai.',
};

const needKey = (...names) => {
  if (!names.some((name) => process.env[name])) {
    throw new AiError(`Chưa có key. Hãy đặt biến môi trường ${names[0]}, rồi mở lại terminal.`);
  }
};

// Gửi lỗi thì bỏ câu vừa thêm, để lần gửi sau lịch sử vẫn hợp lệ.
async function sendWithHistory(history, entry, request) {
  history.push(entry);
  try {
    return await request();
  } catch (error) {
    history.pop();
    throw error;
  }
}

async function connectClaude() {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  // Không truyền key: thư viện tự tìm ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN hoặc phiên "ant auth login".
  const client = new Anthropic();
  return {
    host: new URL(client.baseURL).host,
    async listModels() {
      const page = await client.models.list({ limit: 50 });
      return page.data.map((model) => model.id);
    },
    converse({ model, system, schema }) {
      const messages = [];
      return {
        send: (text, signal) =>
          sendWithHistory(messages, { role: 'user', content: text }, async () => {
            const message = await client.messages
              .stream(
                {
                  model,
                  max_tokens: MAX_OUTPUT_TOKENS,
                  // Lần gửi sau trong cùng cuộc trò chuyện đọc lại phần đã gửi với giá rẻ hơn.
                  cache_control: { type: 'ephemeral' },
                  system,
                  messages,
                  output_config: { format: { type: 'json_schema', schema } },
                },
                { signal },
              )
              .finalMessage();
            if (message.stop_reason !== 'end_turn') {
              const reason = { max_tokens: 'length', model_context_window_exceeded: 'length', refusal: 'refusal' }[message.stop_reason];
              throw new AiError(STOP_MESSAGES[reason ?? 'invalid']);
            }
            messages.push({ role: 'assistant', content: message.content });
            const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens } = message.usage;
            const cached = cache_read_input_tokens ?? 0;
            return {
              text: message.content.findLast((block) => block.type === 'text')?.text ?? '',
              usage: { input: input_tokens + (cache_creation_input_tokens ?? 0) + cached, cached, output: output_tokens },
            };
          }),
      };
    },
  };
}

async function connectChatGpt() {
  needKey('OPENAI_API_KEY');
  const { default: OpenAI } = await import('openai');
  const client = new OpenAI();
  return {
    host: new URL(client.baseURL).host,
    async listModels() {
      const page = await client.models.list();
      return page.data
        .filter(({ id }) => /^(gpt|o\d|chatgpt)/.test(id) && !/audio|realtime|image|tts|transcribe|search|instruct/.test(id))
        .sort((a, b) => b.created - a.created)
        .map((model) => model.id);
    },
    converse({ model, system, schema }) {
      const messages = [{ role: 'system', content: system }];
      return {
        send: (text, signal) =>
          sendWithHistory(messages, { role: 'user', content: text }, async () => {
            const completion = await client.chat.completions.create(
              {
                model,
                messages,
                max_completion_tokens: MAX_OUTPUT_TOKENS,
                response_format: { type: 'json_schema', json_schema: { name: 'tra_loi', strict: true, schema } },
              },
              { signal },
            );
            const choice = completion.choices[0];
            if (choice.message.refusal || choice.finish_reason === 'content_filter') throw new AiError(STOP_MESSAGES.refusal);
            if (choice.finish_reason === 'length') throw new AiError(STOP_MESSAGES.length);
            messages.push({ role: 'assistant', content: choice.message.content });
            const usage = completion.usage;
            return {
              text: choice.message.content ?? '',
              usage: {
                input: usage?.prompt_tokens ?? 0,
                cached: usage?.prompt_tokens_details?.cached_tokens ?? 0,
                output: usage?.completion_tokens ?? 0,
              },
            };
          }),
      };
    },
  };
}

async function connectGemini() {
  needKey('GEMINI_API_KEY', 'GOOGLE_API_KEY');
  const { GoogleGenAI } = await import('@google/genai');
  const baseUrl = process.env.GOOGLE_GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com';
  const client = new GoogleGenAI({
    vertexai: false,
    apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
    httpOptions: { baseUrl },
  });
  return {
    host: new URL(baseUrl).host,
    async listModels() {
      const names = [];
      for await (const model of await client.models.list()) {
        if (model.supportedActions?.includes('generateContent')) names.push(model.name.replace(/^models\//, ''));
      }
      return names;
    },
    converse({ model, system, schema }) {
      const contents = [];
      return {
        send: (text, signal) =>
          sendWithHistory(contents, { role: 'user', parts: [{ text }] }, async () => {
            const response = await client.models.generateContent({
              model,
              contents,
              config: {
                systemInstruction: system,
                responseMimeType: 'application/json',
                responseJsonSchema: schema,
                maxOutputTokens: MAX_OUTPUT_TOKENS,
                abortSignal: signal,
              },
            });
            const candidate = response.candidates?.[0];
            if (candidate?.finishReason === 'MAX_TOKENS') throw new AiError(STOP_MESSAGES.length);
            if (candidate?.finishReason !== 'STOP') throw new AiError(STOP_MESSAGES.refusal);
            contents.push(candidate.content);
            const usage = response.usageMetadata;
            return {
              text: response.text ?? '',
              usage: {
                input: usage?.promptTokenCount ?? 0,
                cached: usage?.cachedContentTokenCount ?? 0,
                output: (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0),
              },
            };
          }),
      };
    },
  };
}

export const PROVIDERS = {
  claude: { name: 'Claude', company: 'Anthropic', officialHost: 'api.anthropic.com', baseUrlEnv: 'ANTHROPIC_BASE_URL', aliases: ['claude', 'anthropic'], connect: connectClaude },
  chatgpt: { name: 'ChatGPT', company: 'OpenAI', officialHost: 'api.openai.com', baseUrlEnv: 'OPENAI_BASE_URL', aliases: ['chatgpt', 'openai', 'gpt'], connect: connectChatGpt },
  gemini: { name: 'Gemini', company: 'Google', officialHost: 'generativelanguage.googleapis.com', baseUrlEnv: 'GOOGLE_GEMINI_BASE_URL', aliases: ['gemini', 'google'], connect: connectGemini },
};

export function findProvider(name) {
  const id = Object.keys(PROVIDERS).find((key) => PROVIDERS[key].aliases.includes(name.toLowerCase()));
  return id ?? null;
}

// Đổi lỗi của thư viện thành câu người dùng làm theo được. Không in thông báo gốc của lỗi 401 vì có thể chứa một phần key.
export function explainAiError(error, { name }) {
  if (error instanceof AiError) return error.message;
  const status = error?.status;
  if (status === 401) return `${name} không chấp nhận key. Hãy kiểm tra lại biến môi trường chứa key.`;
  if (status === 402) return `Tài khoản ${name} đã hết tiền hoặc chưa đặt cách thanh toán.`;
  if (status === 403) return `Tài khoản ${name} không có quyền dùng model hoặc dịch vụ này.`;
  if (status === 404) return `${name} không có model này. Gõ /ai để chọn model khác.`;
  if (status === 429) return `${name} báo đã quá giới hạn sử dụng hoặc hết hạn mức. Hãy đợi một lúc rồi thử lại.`;
  if (status >= 500) return `Máy chủ của ${name} đang gặp sự cố hoặc quá tải (mã ${status}). Hãy thử lại sau.`;
  if (status) return `${name} báo lỗi ${status}: ${error.message}`;
  if (/Connection/.test(error?.constructor?.name ?? '') || /fetch failed/.test(error?.message ?? '')) {
    return `Không kết nối được tới ${name}. Hãy kiểm tra mạng.`;
  }
  return `Không gọi được ${name}: ${error?.message ?? error}`;
}
