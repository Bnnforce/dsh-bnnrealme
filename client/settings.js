/**
 * 设置页（客户端）—— dsh-bnnrealme
 *
 * 照 dsh-bnnbotbox/client/settings.js 的已验证格式写：
 *   window.__ModuleLoader__.load({ id, factory(require) { ... } })
 * id 必须等于包名；React 从模块表 require，不打包第二份。
 *
 * 做三件事：
 *   ① 向 settings.section 注册一页
 *   ② 拉 GET /bnnrealme/config 拿字段与当前值；GET /bnnrealme/status 拿状态
 *   ③ 改完 POST 回去（宿主用 configEditor 保存）
 *
 * ⚠️ 保存会让插件重启（这些字段都不是 volatile）
 */
window.__ModuleLoader__.load({
  id: 'dsh-bnnrealme',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const TOKEN_GLOBAL = '__DSH_BNNREALME_TOKEN__';
    const API = '/bnnrealme/config';
    const STATUS = '/bnnrealme/status';
    const HANDSHAKE = '/bnnrealme/handshake';

    let handshaken = '';
    let lastResult = null;

    /**
     * ★ 2026-12-02 修：注入的全局口令可能**过期**（引擎重启后服务端换值，页面还是旧值）。
     *
     *   旧逻辑：token() 优先返回 window 全局，只要它有值就**永远不握手** ⇒
     *   引擎重启后设置页一直 403「缺少有效令牌」，必须手动刷页面。
     *
     *   现在：握手成功过就以握手值为准（它是服务端当下的真值），
     *        window 全局只当「首屏省一次请求」的快速路径。
     */
    function token() {
      if (handshaken) return handshaken;
      if (typeof window !== 'undefined' && window[TOKEN_GLOBAL]) return window[TOKEN_GLOBAL];
      return '';
    }

    /**
     * 确保拿到口令。
     * @param {boolean} [force] 忽略已有值，强制向服务端要当前口令
     */
    async function ensureToken(force) {
      if (!force) {
        const t = token();
        if (t) return t;
      }
      try {
        const res = await fetch(HANDSHAKE, { method: 'GET', cache: 'no-store' });
        if (!res.ok) return '';
        const data = await res.json();
        if (data && typeof data.token === 'string' && data.token) {
          handshaken = data.token;
          return handshaken;
        }
        return '';
      } catch { return ''; }
    }

    /** 发一次请求（不重试）。 */
    async function fetchOnce(url, method, patch, tk) {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 15000) : null;
      let res;
      try {
        res = await fetch(url, {
          method,
          headers: { 'x-bnnrealme-token': tk, 'content-type': 'application/json' },
          body: patch ? JSON.stringify({ patch }) : undefined,
          signal: ctrl ? ctrl.signal : undefined,
        });
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return { status: 202, data: { ok: true, pending: true, saved: patch, note: '已提交，插件正在重启（本地等待超时）' } };
        }
        throw err;
      } finally {
        if (timer) clearTimeout(timer);
      }
      let data;
      try { data = await res.json(); } catch { throw new Error('HTTP ' + res.status + '（响应不是 JSON）'); }
      return { status: res.status, data };
    }

    /**
     * 发请求；**403 时自动重新握手并重试一次**（2026-12-02）。
     * 引擎重启后服务端口令变了、页面里还是旧值 —— 这样页面不刷新也能自愈。
     */
    async function request(url, method, patch) {
      let tk = await ensureToken();
      let out = await fetchOnce(url, method, patch, tk);

      if (out.status === 403) {
        tk = await ensureToken(true);
        if (tk) out = await fetchOnce(url, method, patch, tk);
      }

      const { status, data } = out;
      if (status === 202 && data && data.ok) return data;
      if (status >= 400 || data.ok === false) {
        handshaken = '';
        throw new Error(data.error || ('HTTP ' + status));
      }
      return data;
    }

    const S = {
      wrap: { maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 12 },
      tabBar: { display: 'flex', flexWrap: 'wrap', gap: 6, paddingBottom: 10,
        borderBottom: '1px solid var(--dsw-alias-border-l2)' },
      tab: { padding: '6px 12px', borderRadius: 999, cursor: 'pointer', fontSize: 13,
        border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent',
        color: 'var(--dsw-alias-label-secondary)' },
      tabActive: { padding: '6px 12px', borderRadius: 999, cursor: 'pointer', fontSize: 13,
        fontWeight: 600, border: '1px solid var(--dsw-alias-state-success-primary, #0a7)',
        background: 'color-mix(in srgb, var(--dsw-alias-state-success-primary, #0a7) 14%, transparent)',
        color: 'var(--dsw-alias-label-primary)' },
      title: { margin: 0, fontSize: 18, fontWeight: 600, color: 'var(--dsw-alias-label-primary)' },
      intro: { margin: 0, fontSize: 13, color: 'var(--dsw-alias-label-tertiary)', lineHeight: '20px' },
      card: { border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 10,
        padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 },
      row: { display: 'flex', alignItems: 'flex-start', gap: 10 },
      label: { flex: 1, display: 'flex', flexDirection: 'column', gap: 2 },
      name: { fontSize: 14, color: 'var(--dsw-alias-label-primary)' },
      hint: { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)', lineHeight: '17px' },
      input: { width: '100%', boxSizing: 'border-box', padding: '6px 8px', fontSize: 13,
        borderRadius: 6, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent',
        color: 'var(--dsw-alias-label-primary)' },
      bar: { display: 'flex', alignItems: 'center', gap: 10, marginTop: 2 },
      btn: { padding: '7px 14px', fontSize: 13, borderRadius: 6,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-fill-tsp-secondary, transparent)',
        color: 'var(--dsw-alias-label-primary)', cursor: 'pointer' },
      notice: { padding: '10px 12px', borderRadius: 8, fontSize: 13, lineHeight: '19px',
        borderLeft: '3px solid currentColor' },
      statusBox: { border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 10,
        padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 },
      statusRow: { display: 'flex', gap: 8, alignItems: 'baseline' },
      statusKey: { minWidth: 90, color: 'var(--dsw-alias-label-tertiary)', fontSize: 12 },
      statusVal: { color: 'var(--dsw-alias-label-primary)', wordBreak: 'break-all' },
    };

    function Section() {
      const [state, setState] = React.useState({ loading: true, error: '' });
      const [draft, setDraft] = React.useState({});
      const [saving, setSaving] = React.useState(false);
      const [notice, setNotice] = React.useState(() => lastResult);
      const [activeTab, setActiveTab] = React.useState('');
      const [status, setStatus] = React.useState({ loading: true, error: '', data: null });
      const alive = React.useRef(true);

      const loadStatus = React.useCallback(() => {
        setStatus((s) => ({ ...s, loading: true, error: '' }));
        request(STATUS, 'GET')
          .then((data) => { if (!alive.current) return; setStatus({ loading: false, error: '', data: data.status }); })
          .catch((err) => { if (!alive.current) return; setStatus({ loading: false, error: err.message, data: null }); });
      }, []);

      React.useEffect(() => {
        alive.current = true;
        request(API, 'GET')
          .then((data) => {
            if (!alive.current) return;
            setState({ loading: false, error: '', fields: data.fields, groups: data.groups || [], values: data.values });
            setDraft(data.values || {});
          })
          .catch((err) => { if (!alive.current) return; setState({ loading: false, error: err.message }); });
        loadStatus();
        return () => { alive.current = false; };
      }, [loadStatus]);

      const set = (key, value) => setDraft((d) => ({ ...d, [key]: value }));

      const changed = Object.keys(draft).filter((k) => {
        const base = state.values ? state.values[k] : undefined;
        return JSON.stringify(draft[k]) !== JSON.stringify(base);
      });

      const save = async () => {
        if (!changed.length) return;
        setSaving(true); setNotice(null);
        const patch = {};
        for (const k of changed) patch[k] = draft[k];
        try {
          const r = await request(API, 'POST', patch);
          setState((s) => ({ ...s, values: { ...s.values, ...patch } }));
          lastResult = { ok: true, at: Date.now(),
            text: r && r.pending ? '已提交，插件正在重启以应用配置。几秒后刷新页面即可看到新值。'
              : '已保存。插件会重启一次使配置生效（当前会话可能短暂中断）。' };
          setNotice(lastResult);
        } catch (err) {
          lastResult = { ok: false, at: Date.now(), text: '保存失败：' + err.message };
          setNotice(lastResult);
        } finally { setSaving(false); }
      };

      if (state.loading) return h('div', { style: S.wrap }, h('p', { style: S.intro }, '读取配置中…'));
      if (state.error) {
        return h('div', { style: S.wrap },
          h('h2', { style: S.title }, 'BnnBot 自治调度器'),
          h('p', { style: { ...S.intro, color: 'var(--dsw-alias-state-warn-primary, #c60)' } },
            '读不到配置：' + state.error));
      }

      const renderControl = (f) => {
        const value = draft[f.key];
        if (f.kind === 'boolean') {
          return h('input', {
            type: 'checkbox', checked: value !== false, 'aria-label': f.label, disabled: saving,
            onChange: (e) => set(f.key, e.target.checked),
            style: { marginTop: 3, cursor: 'pointer' },
          });
        }
        return h('input', {
          type: 'text', value: value == null ? '' : String(value), 'aria-label': f.label,
          disabled: saving, onChange: (e) => set(f.key, e.target.value),
          style: { ...S.input, marginTop: 6 },
        });
      };

      const renderField = (f) => {
        const isBool = f.kind === 'boolean';
        return h('div', { key: f.key, style: { ...S.row, flexDirection: isBool ? 'row' : 'column' } },
          h('label', { style: S.label },
            h('span', { style: S.name }, f.label),
            h('span', { style: S.hint }, f.hint)),
          renderControl(f));
      };

      const groups = state.groups || [];
      const fields = state.fields || [];
      const countOf = (gid) => fields.filter((f) => f.group === gid).length;
      const visibleGroups = groups.filter((g) => countOf(g.id) > 0);
      const orphans = fields.filter((f) => !groups.some((g) => g.id === f.group));
      if (orphans.length) visibleGroups.push({ id: '__other', label: '其它', desc: '未归组的配置项' });
      const curTab = visibleGroups.some((g) => g.id === activeTab) ? activeTab
        : (visibleGroups[0] ? visibleGroups[0].id : '');
      const curGroup = visibleGroups.find((g) => g.id === curTab);
      const curFields = curTab === '__other' ? orphans : fields.filter((f) => f.group === curTab);

      const tabBar = visibleGroups.length > 1 ? h('div', { style: S.tabBar },
        visibleGroups.map((g) => {
          const active = g.id === curTab;
          const n = g.id === '__other' ? orphans.length : countOf(g.id);
          return h('button', { key: 'tab-' + g.id, type: 'button',
            style: active ? S.tabActive : S.tab, onClick: () => setActiveTab(g.id) },
            g.label, h('span', { style: { marginLeft: 5, fontSize: 11, opacity: 0.7 } }, String(n)));
        })) : null;

      /** 状态面板（只读）。 */
      const s = status.data || {};
      const statusPanel = h('div', { style: S.statusBox },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
          h('span', { style: { fontWeight: 600, color: 'var(--dsw-alias-label-primary)' } }, '运行状态'),
          h('button', { type: 'button', style: { ...S.btn, padding: '3px 10px', fontSize: 12 },
            onClick: loadStatus, disabled: status.loading }, status.loading ? '读取中…' : '刷新')),
        status.error
          ? h('div', { style: { color: 'var(--dsw-alias-state-warn-primary, #c60)' } }, '读不到状态：' + status.error)
          : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
              h('div', { style: S.statusRow },
                h('span', { style: S.statusKey }, '最近自检'),
                h('span', { style: S.statusVal }, s.selfcheck || '（未运行）')),
              h('div', { style: S.statusRow },
                h('span', { style: S.statusKey }, '上游版本'),
                h('span', { style: S.statusVal }, s.upstream || '（未检查）')),
              h('div', { style: S.statusRow },
                h('span', { style: S.statusKey }, '最近日报'),
                h('span', { style: S.statusVal }, s.report || '（无）')),
              h('div', { style: S.statusRow },
                h('span', { style: S.statusKey }, '守护进程'),
                h('span', { style: S.statusVal }, s.guard || '（未知）')))
      );

      return h('div', { style: S.wrap },
        h('h2', { style: S.title }, 'BnnBot 自治调度器'),
        h('p', { style: S.intro },
          '每日自检 / 上游升级 / 重启守护 / 日报。改完点保存，插件会重启一次使配置生效。'),
        tabBar,
        curGroup && curGroup.desc ? h('p', { style: { ...S.intro, marginTop: 2 } }, curGroup.desc) : null,
        h('div', { style: S.card }, curFields.map(renderField)),
        notice ? h('div', {
          style: { ...S.notice,
            color: notice.ok ? 'var(--dsw-alias-state-success-primary, #0a7)'
              : 'var(--dsw-alias-state-error-primary, #c00)',
            background: notice.ok ? 'color-mix(in srgb, currentColor 10%, transparent)'
              : 'color-mix(in srgb, currentColor 12%, transparent)' },
          role: 'status', 'aria-live': 'polite',
        }, notice.text) : null,
        h('div', { style: S.bar },
          h('button', { type: 'button',
            style: { ...S.btn,
              opacity: saving || !changed.length ? 0.55 : 1,
              cursor: saving || !changed.length ? 'default' : 'pointer' },
            disabled: saving || !changed.length, onClick: save },
            saving ? '保存中…' : changed.length ? ('保存 ' + changed.length + ' 项')
              : (notice && notice.ok ? '✓ 已保存' : '没有改动')),
          changed.length ? h('button', { type: 'button', style: S.btn, disabled: saving,
            onClick: () => setDraft(state.values || {}) }, '撤销') : null),
        statusPanel);
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'bnnrealme',
          order: 40,
          label: () => 'BnnBot 自治调度器',
        }, Section));
      },
    };
  },
});
