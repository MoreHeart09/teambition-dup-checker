(() => {
  'use strict';

  const DEFAULT_CONFIG = {
    enabled: true,
    sessionEnabled: true,
    sessionField: '会话ID',
    fieldNames: ['超管账号', '超管邮箱'],
    autoCheck: true,
    matchMode: 'exact', // 'exact' (=) | 'contains' (like / ~)
    pageSize: 100
  };

  const CF_CACHE_TTL_MS = 5 * 60 * 1000;
  const PLACEHOLDER_TEXTS = new Set(['待添加', '输入内容', '请输入', '暂无', '']);

  let config = { ...DEFAULT_CONFIG };
  const cfCache = new Map(); // projectId -> { fetchedAt, byName: Map<string, string[]> }
  const taskProjectCache = new Map(); // taskId -> projectId
  const widgetStateMap = new WeakMap(); // rowEl -> state object

  let activePopoverState = null; // { anchorEl, rowEl, fieldName, fieldValue, result }
  let scanTimer = null;
  let lastUrl = location.href;

  // -----------------------------
  // 配置读写
  // -----------------------------
  function normalizeFieldNames(raw) {
    if (!Array.isArray(raw)) return [...DEFAULT_CONFIG.fieldNames];
    const list = raw
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    return list.length > 0 ? Array.from(new Set(list)) : [...DEFAULT_CONFIG.fieldNames];
  }

  function loadConfig() {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome?.storage?.sync) {
        resolve({ ...DEFAULT_CONFIG });
        return;
      }
      chrome.storage.sync.get(DEFAULT_CONFIG, (stored) => {
        config = {
          enabled: stored.enabled !== false,
          sessionEnabled: stored.sessionEnabled !== false,
          sessionField: String(stored.sessionField || '').trim() || DEFAULT_CONFIG.sessionField,
          fieldNames: normalizeFieldNames(stored.fieldNames),
          autoCheck: stored.autoCheck !== false,
          matchMode: stored.matchMode === 'contains' ? 'contains' : 'exact',
          pageSize: Number(stored.pageSize) > 0 ? Math.min(Number(stored.pageSize), 200) : 100
        };
        resolve(config);
      });
    });
  }

  function matchesTargetField(labelText) {
    if (!labelText) return false;
    const normalized = labelText.trim().toLowerCase();
    return config.fieldNames.some((name) => name.trim().toLowerCase() === normalized);
  }

  // -----------------------------
  // URL & 项目/任务上下文解析
  // -----------------------------
  function parseUrlContext() {
    const path = location.pathname || '';
    const projectMatch = path.match(/\/project\/([a-f0-9]{24})/i);
    const taskMatch = path.match(/\/task\/([a-f0-9]{24})/i);
    return {
      projectId: projectMatch ? projectMatch[1] : null,
      taskId: taskMatch ? taskMatch[1] : null
    };
  }

  async function resolveProjectId(urlProjectId, taskId, signal) {
    if (urlProjectId) return urlProjectId;
    if (!taskId) return null;
    if (taskProjectCache.has(taskId)) {
      return taskProjectCache.get(taskId);
    }
    try {
      const resp = await fetch(`https://www.teambition.com/api/tasks/${taskId}`, {
        method: 'GET',
        credentials: 'include',
        signal
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      const pid = data?._projectId || data?.result?._projectId || null;
      if (pid) taskProjectCache.set(taskId, pid);
      return pid;
    } catch (_) {
      return null;
    }
  }

  // -----------------------------
  // Teambition API 调用
  // -----------------------------
  function addFieldToMap(byName, name, cfId) {
    if (!name || !cfId) return;
    const key = String(name).trim().toLowerCase();
    if (!key) return;
    if (!byName.has(key)) {
      byName.set(key, []);
    }
    const list = byName.get(key);
    if (!list.includes(cfId)) {
      list.push(cfId);
    }
  }

  async function fetchProjectCustomFieldMap(projectId, forceRefresh, signal) {
    const cached = cfCache.get(projectId);
    if (!forceRefresh && cached && Date.now() - cached.fetchedAt < CF_CACHE_TTL_MS) {
      return cached.byName;
    }

    const byName = new Map();

    // 1) 主接口：项目自定义字段搜索接口（实测通用且扁平）
    try {
      const url = `https://www.teambition.com/api/projects/${projectId}/scenariofields/search?scope=taskTableHeader&pageSize=2000`;
      const resp = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        signal
      });
      if (resp.ok) {
        const data = await resp.json();
        const items = Array.isArray(data?.result) ? data.result : [];
        for (const item of items) {
          const cfId = item?._customfieldId || item?.customfield?._id || (item?.fieldType === 'customfield' ? item?._id : null);
          const cfName = item?.customfield?.name || item?.name;
          if (cfId && cfName) {
            addFieldToMap(byName, cfName, cfId);
          }
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
    }

    // 2) 兜底接口：任务场景字段配置接口
    if (byName.size === 0) {
      const url = `https://www.teambition.com/api/v2/projects/${projectId}/scenariofieldconfigs?objectType=task&withTaskflowstatus=true&withCustomfields=true`;
      const resp = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        signal
      });
      if (resp.ok) {
        const configs = await resp.json();
        const list = Array.isArray(configs) ? configs : Array.isArray(configs?.result) ? configs.result : [];
        for (const cfg of list) {
          const fields = Array.isArray(cfg?.scenariofields) ? cfg.scenariofields : [];
          for (const item of fields) {
            const cfId = item?._customfieldId || item?.customfield?._id;
            const cfName = item?.customfield?.name;
            if (cfId && cfName) {
              addFieldToMap(byName, cfName, cfId);
            }
          }
        }
      }
    }

    cfCache.set(projectId, { fetchedAt: Date.now(), byName });
    return byName;
  }

  function escapeTqlString(val) {
    return String(val).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }

  function buildTqlClause(cfIds, value, operator) {
    const escaped = escapeTqlString(value);
    const clauses = cfIds.map((cfId) => `cf:${cfId} ${operator} '${escaped}'`);
    const cond = clauses.length === 1 ? clauses[0] : `(${clauses.join(' OR ')})`;
    return `${cond} ORDER BY created DESC`;
  }

  async function queryTasksByCustomField(projectId, cfIds, value, matchMode, signal) {
    const primaryOp = matchMode === 'contains' ? '~' : '=';
    const tryOperators = matchMode === 'contains' ? ['~', 'LIKE', '='] : ['='];

    let lastError = null;
    for (const op of tryOperators) {
      const tql = buildTqlClause(cfIds, value, op);
      const url = `https://www.teambition.com/api/v2/projects/${projectId}/tasks?filter=${encodeURIComponent(tql)}&pageSize=${config.pageSize}`;
      const resp = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        signal
      });
      if (resp.ok) {
        const data = await resp.json();
        const tasks = Array.isArray(data?.result) ? data.result : [];
        const totalSize = typeof data?.totalSize === 'number' ? data.totalSize : tasks.length;
        return { tasks, totalSize, usedOperator: op, fallbackUsed: op !== primaryOp };
      }
      lastError = new Error(`HTTP ${resp.status}`);
      if (resp.status === 401 || resp.status === 403) {
        throw lastError;
      }
    }
    throw lastError || new Error('查重请求失败');
  }

  // -----------------------------
  // DOM 解析与数据提取
  // -----------------------------
  function extractRowInfo(rowEl) {
    const leftEl = rowEl.querySelector('[data-role="object-field-left"]');
    const rightEl = rowEl.querySelector('[data-role="object-field-right"]');
    if (!leftEl || !rightEl) return null;

    const labelEl = leftEl.querySelector('[data-text="line-overflow"]');
    let fieldName = labelEl ? labelEl.textContent.trim() : leftEl.textContent.replace(/^\s*\*\s*/, '').trim();
    if (!fieldName) return null;

    // 正在编辑该字段时（存在激活的输入框），跳过自动刷新避免干扰输入
    const activeEl = document.activeElement;
    const isEditing = Boolean(
      activeEl &&
      rightEl.contains(activeEl) &&
      (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable)
    );

    let fieldValue = '';
    const textValueEl = rightEl.querySelector('.text-value');
    if (textValueEl) {
      if (textValueEl.classList.contains('has-value')) {
        fieldValue = textValueEl.textContent.trim();
      } else {
        fieldValue = '';
      }
    } else {
      // 兼容部分非 textarea 样式的文本字段
      const inputEl = rightEl.querySelector('input, textarea');
      if (inputEl && typeof inputEl.value === 'string') {
        fieldValue = inputEl.value.trim();
      } else {
        const contentEl = rightEl.querySelector('.detail-infos-content');
        const raw = contentEl ? contentEl.textContent.trim() : '';
        fieldValue = PLACEHOLDER_TEXTS.has(raw) ? '' : raw;
      }
    }

    if (PLACEHOLDER_TEXTS.has(fieldValue)) {
      fieldValue = '';
    }

    return { leftEl, rightEl, fieldName, fieldValue, isEditing };
  }

  function buildTaskUrl(task, fallbackProjectId) {
    const projectId = task?._projectId || fallbackProjectId;
    const tasklistId = task?._tasklistId;
    const taskId = task?._id;
    if (projectId && tasklistId && taskId) {
      return `https://www.teambition.com/project/${projectId}/tasks/scrum/${tasklistId}/task/${taskId}`;
    }
    return `https://www.teambition.com/task/${taskId}`;
  }

  function formatDateTime(isoStr) {
    if (!isoStr) return '-';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '-';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // -----------------------------
  // 悬浮面板渲染与定位
  // -----------------------------
  function closePopover() {
    const existing = document.getElementById('tb-dup-popover');
    if (existing) existing.remove();
    activePopoverState = null;
  }

  function positionPopover(popoverEl, anchorEl) {
    const rect = anchorEl.getBoundingClientRect();
    const popWidth = Math.min(440, window.innerWidth - 24);
    const estHeight = Math.min(popoverEl.offsetHeight || 360, 460);

    let left = rect.left;
    if (left + popWidth > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - popWidth - 12);
    }
    if (left < 12) left = 12;

    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    let top;
    if (spaceBelow >= estHeight || spaceBelow >= spaceAbove) {
      top = Math.min(rect.bottom + 8, window.innerHeight - estHeight - 12);
    } else {
      top = Math.max(12, rect.top - estHeight - 8);
    }

    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.top = `${Math.round(top)}px`;
  }

  function renderPopoverList(bodyEl, tasks, projectId, filterText) {
    bodyEl.innerHTML = '';
    const kw = (filterText || '').trim().toLowerCase();
    const visibleTasks = kw
      ? tasks.filter((t) => {
          const hay = [
            t.content,
            t.uniqueId != null ? `#${t.uniqueId}` : '',
            t.executor?.name,
            t.creator?.name,
            t.taskflowstatus?.name,
            t.stage?.name
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return hay.includes(kw);
        })
      : tasks;

    if (visibleTasks.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'tb-dup-pop-empty';
      empty.textContent = kw ? '没有符合关键词的工单' : '✅ 当前项目内没有其他使用此值的重复工单';
      bodyEl.appendChild(empty);
      return;
    }

    for (const task of visibleTasks) {
      const link = document.createElement('a');
      link.className = 'tb-dup-item';
      link.href = buildTaskUrl(task, projectId);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';

      const main = document.createElement('div');
      main.className = 'tb-dup-item-main';

      const topRow = document.createElement('div');
      topRow.className = 'tb-dup-item-top';

      if (task.uniqueId != null) {
        const uid = document.createElement('span');
        uid.className = 'tb-dup-item-uid';
        uid.textContent = `#${task.uniqueId}`;
        topRow.appendChild(uid);
      }

      const title = document.createElement('span');
      title.className = 'tb-dup-item-title';
      title.textContent = task.content || '（无标题工单）';
      topRow.appendChild(title);

      const meta = document.createElement('div');
      meta.className = 'tb-dup-item-meta';

      const statusText = task.taskflowstatus?.name || (task.isDone ? '已完成' : '未完成');
      const statusBadge = document.createElement('span');
      statusBadge.className = 'tb-dup-item-status';
      statusBadge.textContent = statusText;
      meta.appendChild(statusBadge);

      const executorName = task.executor?.name || '待认领';
      const creatorName = task.creator?.name || '-';
      const infoSpan = document.createElement('span');
      infoSpan.textContent = `执行者: ${executorName} · 创建者: ${creatorName} · ${formatDateTime(task.created)}`;
      meta.appendChild(infoSpan);

      main.appendChild(topRow);
      main.appendChild(meta);

      const arrow = document.createElement('span');
      arrow.className = 'tb-dup-item-arrow';
      arrow.textContent = '↗';

      link.appendChild(main);
      link.appendChild(arrow);
      bodyEl.appendChild(link);
    }
  }

  function openPopover(anchorEl, rowEl, state) {
    // 若点击的是当前已打开的同一个锚点，则切换关闭
    if (activePopoverState && activePopoverState.anchorEl === anchorEl) {
      closePopover();
      return;
    }
    closePopover();

    const { fieldName, fieldValue, lastResult, projectId } = state;
    if (!lastResult) return;

    const { otherTasks, otherCount, totalSize, hasCurrentInResults } = lastResult;

    const pop = document.createElement('div');
    pop.id = 'tb-dup-popover';
    pop.addEventListener('mousedown', (e) => e.stopPropagation());
    pop.addEventListener('click', (e) => e.stopPropagation());

    // Header
    const header = document.createElement('div');
    header.className = 'tb-dup-pop-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'tb-dup-pop-title-wrap';

    const titleRow = document.createElement('div');
    titleRow.className = 'tb-dup-pop-title-row';

    const titleEl = document.createElement('span');
    titleEl.className = 'tb-dup-pop-title';
    titleEl.textContent = `同「${fieldName}」查重结果`;

    const countEl = document.createElement('span');
    countEl.className = `tb-dup-pop-count ${otherCount === 0 ? 'tb-dup-pop-count--ok' : ''}`;
    countEl.textContent = otherCount === 0
      ? '无重复'
      : hasCurrentInResults
        ? `另有 ${otherCount} 条重复`
        : `共 ${otherCount} 条匹配`;

    titleRow.appendChild(titleEl);
    titleRow.appendChild(countEl);

    const valRow = document.createElement('div');
    valRow.className = 'tb-dup-pop-value-row';

    const valCode = document.createElement('span');
    valCode.className = 'tb-dup-pop-value';
    valCode.textContent = fieldValue;
    valCode.title = fieldValue;

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'tb-dup-pop-copy';
    copyBtn.textContent = '复制';
    copyBtn.addEventListener('click', () => {
      navigator.clipboard?.writeText(fieldValue).then(() => {
        copyBtn.textContent = '已复制';
        setTimeout(() => {
          copyBtn.textContent = '复制';
        }, 1200);
      });
    });

    valRow.appendChild(valCode);
    valRow.appendChild(copyBtn);

    titleWrap.appendChild(titleRow);
    titleWrap.appendChild(valRow);

    const actions = document.createElement('div');
    actions.className = 'tb-dup-pop-actions';

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'tb-dup-pop-icon-btn';
    refreshBtn.title = '重新查重';
    refreshBtn.textContent = '↻';
    refreshBtn.addEventListener('click', () => {
      closePopover();
      runCheckForRow(rowEl, { forceRefreshCf: true, openAfter: true });
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tb-dup-pop-icon-btn';
    closeBtn.title = '关闭';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', closePopover);

    actions.appendChild(refreshBtn);
    actions.appendChild(closeBtn);

    header.appendChild(titleWrap);
    header.appendChild(actions);
    pop.appendChild(header);

    // 列表较多时显示面板内快速搜索框
    const body = document.createElement('div');
    body.className = 'tb-dup-pop-body';

    if (otherTasks.length >= 5) {
      const searchWrap = document.createElement('div');
      searchWrap.className = 'tb-dup-pop-search-wrap';
      const searchInput = document.createElement('input');
      searchInput.type = 'text';
      searchInput.className = 'tb-dup-pop-search';
      searchInput.placeholder = '按标题 / 编号 / 执行者 / 状态快速过滤...';
      searchInput.addEventListener('input', () => {
        renderPopoverList(body, otherTasks, projectId, searchInput.value);
      });
      searchWrap.appendChild(searchInput);
      pop.appendChild(searchWrap);
    }

    renderPopoverList(body, otherTasks, projectId, '');
    pop.appendChild(body);

    // Footer
    const footer = document.createElement('div');
    footer.className = 'tb-dup-pop-footer';
    const leftTip = document.createElement('span');
    if (totalSize > config.pageSize) {
      leftTip.textContent = `已展示最近 ${otherTasks.length} 条（项目共匹配 ${totalSize} 条）`;
    } else {
      leftTip.textContent = '点击任意工单将在新标签页打开';
    }
    const rightTip = document.createElement('span');
    rightTip.textContent = config.matchMode === 'contains' ? '包含匹配' : '精确匹配';
    footer.appendChild(leftTip);
    footer.appendChild(rightTip);
    pop.appendChild(footer);

    document.body.appendChild(pop);
    positionPopover(pop, anchorEl);

    activePopoverState = { anchorEl, rowEl, fieldName, fieldValue, state };
  }

  // -----------------------------
  // 徽章渲染 & 查重主流程
  // -----------------------------
  function ensureWidget(rowEl, rightEl) {
    let widget = rightEl.querySelector(':scope > .tb-dup-widget');
    if (!widget) {
      widget = document.createElement('div');
      widget.className = 'tb-dup-widget';
      widget.dataset.tbDupWidget = 'true';
      // 阻止事件冒泡，避免点击查重徽章触发 Teambition 字段进入编辑状态
      widget.addEventListener('mousedown', (e) => e.stopPropagation());
      widget.addEventListener('click', (e) => e.stopPropagation());
      rightEl.appendChild(widget);
    }
    return widget;
  }

  function renderWidget(rowEl, state) {
    const { widget } = state;
    if (!widget || !widget.isConnected) return;
    widget.innerHTML = '';

    if (state.status === 'empty') {
      return;
    }

    const badge = document.createElement('button');
    badge.type = 'button';
    badge.className = 'tb-dup-badge';

    if (state.status === 'loading') {
      badge.classList.add('tb-dup-badge--loading');
      badge.disabled = true;
      const spinner = document.createElement('span');
      spinner.className = 'tb-dup-spinner';
      const txt = document.createElement('span');
      txt.textContent = '正在查重...';
      badge.appendChild(spinner);
      badge.appendChild(txt);
      widget.appendChild(badge);
      return;
    }

    if (state.status === 'idle') {
      badge.classList.add('tb-dup-badge--idle');
      badge.textContent = '🔍 点击查重';
      badge.title = `在当前项目内查询「${state.fieldName}」是否重复`;
      badge.addEventListener('click', () => {
        runCheckForRow(rowEl, { forceRefreshCf: false, openAfter: true });
      });
      widget.appendChild(badge);
      return;
    }

    if (state.status === 'error') {
      badge.classList.add('tb-dup-badge--error');
      badge.textContent = '⚠ 查重失败（重试）';
      badge.title = state.errorMessage || '查询失败，点击重试';
      badge.addEventListener('click', () => {
        runCheckForRow(rowEl, { forceRefreshCf: true, openAfter: false });
      });
      widget.appendChild(badge);
      return;
    }

    if (state.status === 'done' && state.lastResult) {
      const { otherCount } = state.lastResult;
      if (otherCount === 0) {
        badge.classList.add('tb-dup-badge--ok');
        badge.textContent = '✓ 无重复工单';
        badge.title = '当前项目内没有其他使用此值的工单，点击可查看详情';
        badge.addEventListener('click', () => openPopover(badge, rowEl, state));
      } else {
        badge.classList.add('tb-dup-badge--warn');
        badge.textContent = `⚠ 发现 ${otherCount} 条重复工单 ▾`;
        badge.title = '点击展开查看重复工单列表';
        badge.addEventListener('click', () => openPopover(badge, rowEl, state));
      }
      widget.appendChild(badge);

      const refreshBtn = document.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'tb-dup-refresh-btn';
      refreshBtn.textContent = '↻';
      refreshBtn.title = '重新查重';
      refreshBtn.addEventListener('click', () => {
        closePopover();
        runCheckForRow(rowEl, { forceRefreshCf: true, openAfter: false });
      });
      widget.appendChild(refreshBtn);
    }
  }

  async function runCheckForRow(rowEl, options = {}) {
    const { forceRefreshCf = false, openAfter = false } = options;
    const state = widgetStateMap.get(rowEl);
    if (!state) return;

    const info = extractRowInfo(rowEl);
    if (!info || !info.fieldValue) {
      state.status = 'empty';
      state.lastResult = null;
      renderWidget(rowEl, state);
      return;
    }

    // 取消该行尚未完成的旧请求
    if (state.abortController) {
      state.abortController.abort();
    }
    const controller = new AbortController();
    state.abortController = controller;

    state.fieldName = info.fieldName;
    state.fieldValue = info.fieldValue;
    state.status = 'loading';
    state.errorMessage = '';
    renderWidget(rowEl, state);

    const { projectId: urlProjectId, taskId } = parseUrlContext();
    state.checkedTaskId = taskId;
    state.checkedValue = info.fieldValue;
    state.checkedMatchMode = config.matchMode;

    try {
      const projectId = await resolveProjectId(urlProjectId, taskId, controller.signal);
      if (!projectId) {
        throw new Error('未能识别当前项目 ID');
      }
      state.projectId = projectId;

      let cfMap = await fetchProjectCustomFieldMap(projectId, forceRefreshCf, controller.signal);
      let cfIds = cfMap.get(info.fieldName.trim().toLowerCase());

      // 若缓存未命中（例如刚新建的自定义字段），自动强制刷新一次字段表
      if ((!cfIds || cfIds.length === 0) && !forceRefreshCf) {
        cfMap = await fetchProjectCustomFieldMap(projectId, true, controller.signal);
        cfIds = cfMap.get(info.fieldName.trim().toLowerCase());
      }

      if (!cfIds || cfIds.length === 0) {
        throw new Error(`未在当前项目中找到字段「${info.fieldName}」的 ID`);
      }

      const { tasks, totalSize } = await queryTasksByCustomField(
        projectId,
        cfIds,
        info.fieldValue,
        config.matchMode,
        controller.signal
      );

      if (controller.signal.aborted) return;

      const hasCurrentInResults = Boolean(taskId && tasks.some((t) => t._id === taskId));
      const otherTasks = taskId ? tasks.filter((t) => t._id !== taskId) : tasks;
      const otherCount = hasCurrentInResults
        ? Math.max(otherTasks.length, totalSize - 1)
        : Math.max(otherTasks.length, totalSize);

      state.status = 'done';
      state.lastResult = {
        otherTasks,
        otherCount,
        totalSize,
        hasCurrentInResults
      };
      renderWidget(rowEl, state);

      if (openAfter && state.widget) {
        const badgeEl = state.widget.querySelector('.tb-dup-badge');
        if (badgeEl) {
          openPopover(badgeEl, rowEl, state);
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      state.status = 'error';
      state.errorMessage = err?.message || '网络请求异常';
      state.lastResult = null;
      renderWidget(rowEl, state);
    }
  }

  // -----------------------------
  // DOM 扫描与监听
  // -----------------------------
  function sessionUrl(info) {
    const normalize = name => name.replace(/\s+/g, '').toLowerCase();
    if (!config.enabled || !config.sessionEnabled || !info?.fieldValue || info.isEditing ||
        normalize(info.fieldName) !== normalize(config.sessionField)) return '';
    const url = new URL('https://app.salesmartly.com/next/contact/chat-management/session-list');
    url.searchParams.set('tab_type', '0');
    url.searchParams.set('chat_session_code', info.fieldValue);
    return url.href;
  }

  function updateSessionLink(row, info) {
    let link = info.rightEl.querySelector(':scope > .tb-session-link');
    const href = sessionUrl(info);
    if (!href) {
      link?.remove();
      return;
    }
    if (!link) {
      link = document.createElement('a');
      link.className = 'tb-session-link';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg>查会话 ↗';
      for (const type of ['pointerdown','mousedown','click','auxclick','keydown']) {
        link.addEventListener(type, event => {
          event.stopPropagation();
          // 工单切换时，页面可能比 DOM 观察器先更新。
          const current = sessionUrl(extractRowInfo(row));
          if (!current) event.preventDefault();
          else if (link.href !== current) link.href = current;
        });
      }
      info.rightEl.appendChild(link);
    }
    if (link.href !== href) {
      link.href = href;
      link.title = '在 SaleSmartly 已结束会话中搜索 ' + info.fieldValue;
    }
  }

  function removeAllWidgets() {
    closePopover();
    document.querySelectorAll('.tb-session-link, .tb-dup-widget[data-tb-dup-widget="true"]').forEach((el) => el.remove());
  }

  function scanTaskDetailFields(forceRecheck = false) {
    if (!config.enabled) {
      removeAllWidgets();
      return;
    }

    // 如果当前悬浮面板锚点已经脱离 DOM（如弹窗已关闭），自动关闭面板
    if (activePopoverState && !activePopoverState.anchorEl.isConnected) {
      closePopover();
    }

    const rows = document.querySelectorAll('[data-type="scenariofields"] [data-role="object-field"]');
    const { taskId } = parseUrlContext();

    for (const rowEl of rows) {
      const info = extractRowInfo(rowEl);
      if (!info) continue;

      updateSessionLink(rowEl, info);
      const isTarget = matchesTargetField(info.fieldName);
      if (!isTarget) {
        // 如果用户在设置里移除了该字段名，清理旧挂件
        const oldWidget = info.rightEl.querySelector(':scope > .tb-dup-widget');
        if (oldWidget) oldWidget.remove();
        widgetStateMap.delete(rowEl);
        continue;
      }

      if (info.isEditing) {
        continue;
      }

      const widget = ensureWidget(rowEl, info.rightEl);
      let state = widgetStateMap.get(rowEl);
      if (!state) {
        state = {
          widget,
          fieldName: info.fieldName,
          fieldValue: '',
          projectId: null,
          status: 'empty',
          lastResult: null,
          checkedValue: null,
          checkedTaskId: null,
          checkedMatchMode: null,
          abortController: null,
          errorMessage: ''
        };
        widgetStateMap.set(rowEl, state);
      } else {
        state.widget = widget;
      }

      if (!info.fieldValue) {
        if (state.status !== 'empty') {
          if (state.abortController) state.abortController.abort();
          state.status = 'empty';
          state.fieldValue = '';
          state.checkedValue = '';
          state.lastResult = null;
          renderWidget(rowEl, state);
        }
        continue;
      }

      const changed =
        forceRecheck ||
        state.checkedValue !== info.fieldValue ||
        state.checkedTaskId !== taskId ||
        state.checkedMatchMode !== config.matchMode;

      if (!changed) continue;

      state.fieldName = info.fieldName;
      state.fieldValue = info.fieldValue;

      if (config.autoCheck) {
        runCheckForRow(rowEl, { forceRefreshCf: forceRecheck, openAfter: false });
      } else {
        state.status = 'idle';
        state.checkedValue = info.fieldValue;
        state.checkedTaskId = taskId;
        state.checkedMatchMode = config.matchMode;
        state.lastResult = null;
        renderWidget(rowEl, state);
      }
    }
  }

  function scheduleScan(delay = 180) {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      scanTimer = null;
      scanTaskDetailFields(false);
    }, delay);
  }

  // -----------------------------
  // 全局事件绑定与初始化
  // -----------------------------
  function bindGlobalListeners() {
    // 点击空白处关闭悬浮列表
    document.addEventListener('mousedown', (e) => {
      const pop = document.getElementById('tb-dup-popover');
      if (!pop) return;
      if (pop.contains(e.target)) return;
      if (activePopoverState?.anchorEl?.contains(e.target)) return;
      closePopover();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closePopover();
    });

    window.addEventListener('resize', () => {
      const pop = document.getElementById('tb-dup-popover');
      if (pop && activePopoverState?.anchorEl?.isConnected) {
        positionPopover(pop, activePopoverState.anchorEl);
      } else if (pop) {
        closePopover();
      }
    });

    for (const type of ['focusin', 'focusout', 'input']) {
      document.addEventListener(type, event => {
        if (event.target.closest?.('[data-role="object-field-right"]')) scheduleScan(100);
      });
    }

    // DOM 变更观察（应对 Teambition SPA 弹窗打开、任务切换、字段保存）
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.target instanceof Element && (m.target.closest('.tb-dup-widget') || m.target.closest('#tb-dup-popover'))) {
          continue;
        }
        scheduleScan(200);
        break;
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });

    // SPA 路由变化兜底监听
    setInterval(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        closePopover();
        scheduleScan(250);
      }
    }, 500);

    // 响应设置变更，立即生效无需刷新页面
    if (typeof chrome !== 'undefined' && chrome?.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'sync') return;
        loadConfig().then(() => {
          closePopover();
          scanTaskDetailFields(true);
        });
      });
    }

    // 响应 popup 主动指令（如清除缓存并重新查重）
    if (typeof chrome !== 'undefined' && chrome?.runtime?.onMessage) {
      chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        if (msg?.type === 'CLEAR_CACHE_AND_RECHECK') {
          cfCache.clear();
          taskProjectCache.clear();
          closePopover();
          scanTaskDetailFields(true);
          sendResponse({ ok: true });
        }
      });
    }
  }

  loadConfig().then(() => {
    bindGlobalListeners();
    scheduleScan(300);
  });
})();
