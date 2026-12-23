// Keep both entry points in popup.js for compatibility with the v1.1 installer.
const repo = 'MoreHeart09/teambition-dup-checker';
const releases = 'https://github.com/' + repo + '/releases';
const version = chrome.runtime.getManifest().version;
const interval = 360;
const isNewer = candidate => candidate.localeCompare(version, 'en', { numeric: true }) > 0;

if (typeof document === 'undefined') {
  const alarm = 'release-check';
  let pending;
  async function badge(state) {
    const show = state.latest && isNewer(state.latest) && !(state.until > Date.now());
    await chrome.action.setBadgeBackgroundColor({color:'#e32947'});
    await chrome.action.setBadgeText({text:show ? '•' : ''});
  }

  async function query() {
    const prior = (await chrome.storage.local.get('release')).release || {};
    let state;
    try {
      const response = await fetch('https://api.github.com/repos/' + repo + '/releases/latest', {
        cache:'no-store', credentials:'omit', signal:AbortSignal.timeout(12000)
      });
      if (!response.ok) throw Error(String(response.status));
      const data = await response.json();
      const latest = /^v(\d+\.\d+\.\d+)$/.exec(data.tag_name)?.[1];
      if (!latest || data.draft || data.prerelease ||
          !['install.cmd','Teambition.zip'].every(name => data.assets.some(a => a.name === name && a.size > 0))) throw Error('invalid');
      state = { latest, notes:String(data.body || '').slice(0,3000), checked:Date.now(),
        until:prior.latest === latest ? prior.until || 0 : 0 };
    } catch (error) {
      state = {...prior, error: ['403','429'].includes(error.message) ? 'GitHub 请求受限，请稍后再试' : '检查失败，请检查网络或稍后重试'};
    }
    await chrome.storage.local.set({release:state});
    await badge(state);
    return state;
  }
  function check() {
    return pending ||= query().finally(() => { pending = null; });
  }
  async function start(force) {
    const state = (await chrome.storage.local.get('release')).release || {};
    if (!await chrome.alarms.get(alarm)) chrome.alarms.create(alarm,{periodInMinutes:interval});
    if (force || !state.checked || Date.now()-state.checked >= interval*60000) await check();
    else await badge(state);
  }
  chrome.runtime.onInstalled.addListener(() => start(true));
  chrome.runtime.onStartup.addListener(() => start(false));
  chrome.alarms.onAlarm.addListener(async a => {
    if (a.name === alarm) await check();
    if (a.name === 'remind') await badge((await chrome.storage.local.get('release')).release || {});
  });
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (sender.url !== chrome.runtime.getURL('popup.html')) return;
    if (msg.type === 'CHECK') check().then(respond, () => respond({error:'检查失败，请重试'}));
    else if (msg.type === 'LATER') {
      (async () => {
        const state = await (pending || chrome.storage.local.get('release').then(x => x.release));
        if (state?.latest === msg.latest) {
          state.until = Date.now()+interval*60000;
          await chrome.storage.local.set({release:state});
          chrome.alarms.create('remind',{when:state.until});
          await badge(state);
        }
        respond(state);
      })();
    } else return;
    return true;
  });
} else {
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
  const el = id => document.getElementById(id);
  let state = {};
  function link(id,url) {
    el(id).href=url;
    el(id).target='_blank';
    el(id).rel='noopener noreferrer';
  }
  link('history',releases);
  function render(data={}) {
    state=data;
    const newer = !!data.latest && isNewer(data.latest);
    const notify = newer && !(data.until > Date.now());
    el('openUpdates').classList.toggle('new',notify);
    el('updateLabel').textContent=notify ? '新版 v'+data.latest+' ›' : '检查更新 ›';
    el('headline').textContent=newer ? '发现新版本 v'+data.latest :
      data.latest && !data.error ? (data.latest===version?'已是最新版本':'当前版本高于正式版') : '当前版本 v'+version;
    el('checked').textContent=[data.error, data.checked && '上次成功检查 '+new Date(data.checked).toLocaleString('zh-CN'),
      newer && !notify && '已暂停提醒至 '+new Date(data.until).toLocaleTimeString('zh-CN')].filter(Boolean).join(' · ');
    el('notes').textContent=data.notes || '';
    el('later').hidden=!notify;
    el('download').hidden=!newer;
    el('zip').hidden=!data.latest;
    const base=releases+'/download/v'+data.latest+'/';
    link('download',base+'install.cmd');
    link('zip',base+'Teambition.zip');
  }
  function page(updates) {
    el('settings').hidden=el('saveBtn').hidden=el('openUpdates').hidden=updates;
    el('updates').hidden=!updates;
  }
  async function request(type) {
    el('check').disabled=el('later').disabled=true;
    el('checked').textContent=type==='CHECK'?'正在检查 GitHub 正式版…':'正在保存…';
    try { render(await chrome.runtime.sendMessage({type, latest:state.latest})); }
    catch { render({...state,error:'请重新加载插件后再试'}); }
    finally { el('check').disabled=el('later').disabled=false; }
  }
  el('openUpdates').onclick=()=>{page(true); if (!state.latest || !isNewer(state.latest)) request('CHECK');};
  el('check').onclick=()=>request('CHECK');
  el('later').onclick=async()=>{await request('LATER');page(false);};
  el('back').onclick=()=>page(false);
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local' && changes.release) render(changes.release.newValue);
  });
  chrome.storage.local.get('release').then(data=>render(data.release));
}
