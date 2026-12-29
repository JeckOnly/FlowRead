// 浏览器滑杆只提供轨道和滑块，填充长度随值同步更新。
export function setRange(input, value) {
  input.value = value;
  const fraction = (input.valueAsNumber - input.min) / (input.max - input.min);
  input.style.setProperty('--fill', `${fraction * 100}%`);
}

export function formatLevel(value) {
  return value.toLocaleString(document.documentElement.lang);
}

// 弹窗和设置页共用同一组示意词，跟随释义语言。
export function updateModeSamples(language) {
  const gloss = { zh: '海', ja: '海', ko: '바다' }[language] || '海';
  for (const sample of document.querySelectorAll('.mode-sample i')) {
    sample.textContent = gloss;
  }
}
