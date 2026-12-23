(() => {
  'use strict';

  const DEFAULT_CONFIG = {
    enabled: true,
    sessionEnabled: true,
    sessionField: '会话ID',
    fieldNames: ['超管账号', '超管邮箱'],
    autoCheck: true,
    matchMode: 'exact',
    pageSize: 100
  };

  const enabledToggle = document.getElementById('enabledToggle');
  const fieldNamesInput = document.getElementById('fieldNamesInput');
  const autoCheckToggle = document.getElementById('autoCheckToggle');
  const matchModeSelect = document.getElementById('matchModeSelect');
  const saveBtn = document.getElementById('saveBtn');
  const refreshCacheBtn = document.getElementById('refreshCacheBtn');
  const statusToast = document.getElementById('statusToast');

  const sessionEnabled = document.querySelector('#sessionEnabled');
  const sessionField = document.querySelector('#sessionField');
  document.querySelector('#version').textContent = 'v' + chrome.runtime.getManifest().version;
  function updateState() {
    document.querySelector('#state').textContent = enabledToggle.checked ? '已启用' : '已停用';
  }

  let toastTimer = null;

  function showToast(msg, isError = false) {
    statusToast.textContent = msg;
    statusToast.classList.toggle('error', isError);
    statusToast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      statusToast.classList.remove('show');
    }, 2200);
  }

  function parseFieldNames(text) {
    return Array.from(
      new Set(
        String(text || '')
          .split(/[\r\n,，、;；]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
  }

  function loadSettings() {
    chrome.storage.sync.get(DEFAULT_CONFIG, (stored) => {
      enabledToggle.checked = stored.enabled !== false;
      updateState();
      sessionEnabled.checked = stored.sessionEnabled !== false;
      sessionField.value = stored.sessionField;
      const names = Array.isArray(stored.fieldNames) && stored.fieldNames.length > 0
        ? stored.fieldNames
        : DEFAULT_CONFIG.fieldNames;
      fieldNamesInput.value = names.join('，');
      autoCheckToggle.checked = stored.autoCheck !== false;
      matchModeSelect.value = stored.matchMode === 'contains' ? 'contains' : 'exact';
    });
  }

  function saveSettings() {
    const fieldNames = parseFieldNames(fieldNamesInput.value);
    if (fieldNames.length === 0) {
      showToast('请至少填写一个监控字段名称', true);
      fieldNamesInput.focus();
      return;
    }

    sessionField.value = sessionField.value.trim() || DEFAULT_CONFIG.sessionField;
    const nextConfig = {
      enabled: enabledToggle.checked,
      sessionEnabled: sessionEnabled.checked,
      sessionField: sessionField.value,
      fieldNames,
      autoCheck: autoCheckToggle.checked,
      matchMode: matchModeSelect.value === 'contains' ? 'contains' : 'exact',
      pageSize: DEFAULT_CONFIG.pageSize
    };

    chrome.storage.sync.set(nextConfig, () => {
      if (chrome.runtime.lastError) {
        showToast(`保存失败：${chrome.runtime.lastError.message}`, true);
        return;
      }
      fieldNamesInput.value = fieldNames.join('，');
      showToast('✓ 设置已保存并实时生效');
    });
  }

  function clearCacheAndRecheck() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs?.[0];
      if (!tab?.id) {
        showToast('未找到当前标签页', true);
        return;
      }
      chrome.tabs.sendMessage(tab.id, { type: 'CLEAR_CACHE_AND_RECHECK' }, (resp) => {
        if (chrome.runtime.lastError || !resp?.ok) {
          showToast('请先切换到已打开的 Teambition 页面', true);
          return;
        }
        showToast('✓ 已清除字段缓存并重新查重');
      });
    });
  }

  saveBtn.addEventListener('click', saveSettings);
  enabledToggle.addEventListener('change', () => {
    updateState();
    chrome.storage.sync.set({ enabled: enabledToggle.checked }).catch(() => {
      enabledToggle.checked = !enabledToggle.checked;
      updateState();
      showToast('开关保存失败', true);
    });
  });
  refreshCacheBtn.addEventListener('click', clearCacheAndRecheck);

  loadSettings();
})();
