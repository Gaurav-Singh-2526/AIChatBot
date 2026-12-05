const axios = require("axios");
const readline = require("readline");
const { PassThrough } = require("stream");

const GROQ_BASE_URL = (
  process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1"
)
  .trim()
  .replace(/\/+$/, "");

const PREFERRED_CHAT_MODELS = [
  "openai/gpt-oss-20b",
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-120b",
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "allam-2-7b"
];

const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;
let groqKeyCursor = 0;
let cachedModels = null;
let cachedModelsExpiresAt = 0;

function getDefaultModel() {
  return (process.env.GROQ_MODEL || "openai/gpt-oss-20b").trim();
}

function getGroqApiKeys() {
  const keys = [];
  if (typeof process.env.GROQ_API_KEYS === "string" && process.env.GROQ_API_KEYS.trim()) {
    for (const part of process.env.GROQ_API_KEYS.split(",")) {
      const k = part.trim();
      if (k && !keys.includes(k)) keys.push(k);
    }
  }
  if (typeof process.env.GROQ_API_KEY === "string" && process.env.GROQ_API_KEY.trim()) {
    const single = process.env.GROQ_API_KEY.trim();
    if (!keys.includes(single)) keys.unshift(single);
  }
  return keys;
}

function isNonChatModel(modelId) {
  return /whisper|tts|orpheus|prompt-guard|safeguard/i.test(modelId);
}

async function withGroqKeyFailover(executor) {
  const keys = getGroqApiKeys();
  if (keys.length === 0) {
    const err = new Error(
      "GROQ_API_KEY is not configured. Add GROQ_API_KEY or GROQ_API_KEYS to backend environment variables."
    );
    err.code = "GROQ_KEY_MISSING";
    throw err;
  }

  const startIndex = groqKeyCursor % keys.length;
  groqKeyCursor = (groqKeyCursor + 1) % keys.length;

  let lastError;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[(startIndex + i) % keys.length];
    try {
      return await executor(key);
    } catch (err) {
      lastError = err;
      const status = err.response?.status;
      if ((status === 429 || status === 401 || status === 403) && i < keys.length - 1) {
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

async function listGroqModels(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedModels && now < cachedModelsExpiresAt) {
    return cachedModels;
  }

  const models = await withGroqKeyFailover(async (apiKey) => {
    const response = await axios.get(`${GROQ_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      timeout: 10000
    });
    const raw = Array.isArray(response.data?.data) ? response.data.data : [];
    const filtered = raw
      .filter((m) => m.id && !isNonChatModel(m.id))
      .map((m) => ({
        name: m.id,
        size: null,
        modifiedAt: m.created ? new Date(m.created * 1000).toISOString() : null
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    if (filtered.length > 0) return filtered;
    return PREFERRED_CHAT_MODELS.map((name) => ({
      name,
      size: null,
      modifiedAt: null
    }));
  });

  cachedModels = models;
  cachedModelsExpiresAt = Date.now() + MODEL_CACHE_TTL_MS;
  return models;
}

function pickBestAccessibleModel(requestedModel, availableIds) {
  const clean =
    typeof requestedModel === "string" ? requestedModel.trim() : "";

  if (clean && availableIds.includes(clean)) {
    return clean;
  }

  const envModel = getDefaultModel();
  if (envModel && availableIds.includes(envModel)) {
    return envModel;
  }

  for (const preferred of PREFERRED_CHAT_MODELS) {
    if (availableIds.includes(preferred)) {
      return preferred;
    }
  }

  return availableIds[0] || envModel;
}

async function resolveGroqModel(requestedModel, forceRefresh = false) {
  const fallback = getDefaultModel();
  const clean =
    typeof requestedModel === "string" &&
    requestedModel.trim() &&
    !requestedModel.includes(":") &&
    requestedModel.trim() !== "llama3"
      ? requestedModel.trim()
      : fallback;

  try {
    const models = await listGroqModels(forceRefresh);
    const ids = models.map((m) => m.name);
    if (ids.length > 0) {
      return pickBestAccessibleModel(clean, ids);
    }
  } catch {
    // Fall back to configured model if /models lookup fails transiently
  }

  return clean;
}

function isModelAccessError(error) {
  const status = error?.response?.status;
  const msg = String(error?.response?.data?.error?.message || "");
  const code = String(error?.response?.data?.error?.code || "");
  return (
    (status === 400 || status === 404) &&
    (code === "model_not_found" ||
      /does not exist|not have access|model.*not found/i.test(msg))
  );
}

function convertGroqSseToNdjson(sseStream, signal) {
  const output = new PassThrough();
  const rl = readline.createInterface({
    input: sseStream,
    crlfDelay: Infinity
  });

  const cleanup = () => {
    rl.close();
    if (typeof sseStream.destroy === "function") {
      sseStream.destroy();
    }
  };

  if (signal) {
    if (signal.aborted) {
      cleanup();
      output.end();
      return output;
    }
    signal.addEventListener("abort", cleanup, { once: true });
  }

  (async () => {
    try {
      for await (const line of rl) {
        if (signal?.aborted) break;
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith("data:")) continue;

        const dataStr = trimmed.slice(5).trim();
        if (dataStr === "[DONE]") {
          output.write(JSON.stringify({ done: true }) + "\n");
          break;
        }

        try {
          const parsed = JSON.parse(dataStr);
          if (parsed.error) {
            output.write(
              JSON.stringify({
                error: parsed.error.message || "Groq stream error"
              }) + "\n"
            );
            break;
          }
          const delta = parsed.choices?.[0]?.delta?.content || "";
          if (delta) {
            output.write(
              JSON.stringify({ message: { content: delta }, done: false }) + "\n"
            );
          }
        } catch {
          // Ignore malformed SSE comment/keepalive frames
        }
      }
      output.end();
    } catch (err) {
      if (!signal?.aborted) {
        output.destroy(err);
      } else {
        output.end();
      }
    } finally {
      if (signal) {
        signal.removeEventListener("abort", cleanup);
      }
    }
  })();

  return output;
}

exports.getDefaultModel = getDefaultModel;
exports.listGroqModels = listGroqModels;
exports.resolveGroqModel = resolveGroqModel;

exports.formatAIError = (error, selectedModel) => {
  if (error?.code === "GROQ_KEY_MISSING") {
    return "Groq API key is not configured. Add GROQ_API_KEY or GROQ_API_KEYS in backend environment variables.";
  }

  const status = error?.response?.status;
  const apiMessage = error?.response?.data?.error?.message || "";

  if (status === 401) {
    return "Invalid Groq API key. Please check GROQ_API_KEY / GROQ_API_KEYS.";
  }
  if (status === 429) {
    return "Groq rate limit reached across configured API keys. Please try again shortly.";
  }
  if (status === 400 || status === 404) {
    return (
      apiMessage ||
      `Groq model "${selectedModel || getDefaultModel()}" is unavailable.`
    );
  }
  return "AI service (Groq) is unavailable. Please check your Groq API key and try again.";
};

exports.generateAIResponse = async ({
  model,
  messages,
  options = {},
  format,
  signal,
  timeout = 120000
}) => {
  const runRequest = async (resolvedModel) =>
    withGroqKeyFailover(async (apiKey) => {
      const payload = {
        model: resolvedModel,
        messages,
        stream: false,
        temperature: options.temperature ?? 0.7
      };
      if (format === "json") {
        payload.response_format = { type: "json_object" };
      }

      const response = await axios.post(
        `${GROQ_BASE_URL}/chat/completions`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json"
          },
          timeout,
          signal
        }
      );

      const content = response.data?.choices?.[0]?.message?.content?.trim();
      if (!content) {
        throw new Error("Groq returned an empty response");
      }
      return content;
    });

  const resolvedModel = await resolveGroqModel(model);
  try {
    return await runRequest(resolvedModel);
  } catch (err) {
    if (isModelAccessError(err)) {
      const fallbackModel = await resolveGroqModel(null, true);
      if (fallbackModel && fallbackModel !== resolvedModel) {
        return runRequest(fallbackModel);
      }
    }
    throw err;
  }
};

exports.generateAIStream = async ({
  model,
  messages,
  signal,
  options = {}
}) => {
  const runStream = async (resolvedModel) =>
    withGroqKeyFailover(async (apiKey) => {
      const response = await axios.post(
        `${GROQ_BASE_URL}/chat/completions`,
        {
          model: resolvedModel,
          messages,
          stream: true,
          temperature: options.temperature ?? 0.7
        },
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json"
          },
          responseType: "stream",
          timeout: 0,
          signal
        }
      );

      return convertGroqSseToNdjson(response.data, signal);
    });

  const resolvedModel = await resolveGroqModel(model);
  try {
    return await runStream(resolvedModel);
  } catch (err) {
    if (isModelAccessError(err)) {
      const fallbackModel = await resolveGroqModel(null, true);
      if (fallbackModel && fallbackModel !== resolvedModel) {
        return runStream(fallbackModel);
      }
    }
    throw err;
  }
};
