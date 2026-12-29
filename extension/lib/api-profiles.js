// 设置页、弹窗和后台共用。预设仅供填表，思考参数由实际接口和模型决定。
export const API_PRESETS = [
  { name: '智谱 GLM', apiBase: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4.7-flash', limit: 1, thinking: 'thinking' },
  { name: '豆包 Seed', apiBase: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seed-2-0-mini-260428', limit: 2, thinking: 'thinking' },
  { name: 'DeepSeek', apiBase: 'https://api.deepseek.com', model: 'deepseek-flash', limit: 2, thinking: 'thinking' },
  { name: '硅基流动 Qwen', apiBase: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen3.5-4B', limit: 1, thinking: 'enable_thinking' },
];

export const MAX_API_LIMIT = 16;
export const apiLimit = (value) => Number.isInteger(value) && value > 0 ? Math.min(value, MAX_API_LIMIT) : 2;

export function apiURL(base) {
  try {
    const url = new URL(base);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password && !url.search && !url.hash) return url;
  } catch { /* 表单可能还没填完 */ }
  return null;
}

export function thinkingParam({ apiBase, model }) {
  const host = apiURL(apiBase)?.hostname;
  return API_PRESETS.find((p) => new URL(p.apiBase).hostname === host && p.model === model)?.thinking;
}

export function thinkingBody(profile) {
  const { thinking } = profile;
  if (thinking !== 'enabled' && thinking !== 'disabled') return {};
  switch (thinkingParam(profile)) {
    case 'thinking': return { thinking: { type: thinking } };
    case 'enable_thinking': return { enable_thinking: thinking === 'enabled' };
    default: return {};
  }
}

export function apiRoute(settings, key) {
  const profiles = new Map(settings.apiProfiles.map((p) => [p.id, p]));
  const route = [];
  for (const { id, thinking } of settings[key]) {
    const p = profiles.get(id);
    if (!p) continue;
    profiles.delete(id); // 每次请求只尝试同一配置一次
    route.push({ ...p, thinking: thinkingParam(p) && thinking || 'default' });
  }
  return route;
}
