const {
  listGroqModels,
  getDefaultModel
} = require("../services/groqService");

exports.getModels = async (req, res) => {
  const defaultModel = getDefaultModel();
  try {
    const models = await listGroqModels(true);
    const names = models.map((m) => m.name);
    const resolvedDefault = names.includes(defaultModel)
      ? defaultModel
      : names[0] || defaultModel;

    return res.status(200).json({
      success: true,
      provider: "groq",
      groqReachable: true,
      defaultModel: resolvedDefault,
      models
    });
  } catch (_error) {
    return res.status(200).json({
      success: true,
      provider: "groq",
      groqReachable: false,
      defaultModel,
      models: [
        { name: defaultModel, size: null, modifiedAt: null },
        { name: "qwen/qwen3.8-27b", size: null, modifiedAt: null },
        { name: "openai/gpt-oss-120b", size: null, modifiedAt: null }
      ]
    });
  }
};
