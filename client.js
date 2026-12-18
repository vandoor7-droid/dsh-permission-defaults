/**
 * Client half of the new-session Auto review default.
 *
 * The General settings seat `settings.general.item` is a list whose entries
 * deduplicate by `id`, lowest priority rendering: registering the shipped
 * `permission` seat at priority -1 shadows that row instead of adding a second
 * one. The row keeps the shipped layout and writes two Host settings
 * namespaces:
 *   - `permission-auto-default.enabled` — this bundle's volatile switch; while
 *     it is on, the host half starts every new Session in Auto review.
 *   - `permission.defaultPreset` — the ordinary default for the other presets,
 *     which also stays the fallback when the Auto integration is not loaded.
 */

window.__ModuleLoader__.load({
  id: 'dsh-permission-auto-default',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const primitives = require('@deepseek-ai/dsh-client-ui-primitives')
    const Menu = primitives.Menu
    const RiskConfirmation = primitives.RiskConfirmation
    const IconChevronDown = primitives.IconChevronDownOutlineRegular

    /** Package identity: must equal the manifest name the Loader entry resolves. */
    const PACKAGE_NAME = 'dsh-permission-auto-default'
    /** Loader entry id of the host half, which is also its Settings namespace. */
    const ENTRY_ID = 'permission-auto-default'
    /** Settings namespace owned by the permission domain. */
    const PERMISSION_ENTRY_ID = 'permission'
    /** Locale namespace owned by this client plugin. */
    const LOCALE_NS = 'auto-review-default'
    /** Fixed identity of the experimental per-call review preset. */
    const AUTO_PRESET = 'auto'
    /** Preset that requires its own explicit risk acknowledgement. */
    const FULL_ACCESS_PRESET = 'danger-full-access'
    /** Payload-free catalog invalidation the permission domain emits. */
    const CATALOG_EVENT = 'permission-presets/catalog-changed'

    const en = {
      'title': 'Permission',
      'description': 'Choose the default permission mode for new sessions',
      'loading': 'Loading',
      'unavailable': 'Unavailable',
      'preset.readOnly': 'Read Only',
      'preset.workspaceWrite': 'Workspace Write',
      'preset.fullAccess': 'Full access',
      'preset.auto': 'Auto review',
      'auto.badge': 'EXP',
      'auto.defaultDescription': 'New sessions run without a sandbox and are reviewed per tool call before it executes.',
      'confirm.title': 'Enable Full access?',
      'confirm.description': 'Full access lets new sessions reduce confirmation steps and perform more actions directly, including sensitive operations, file changes, or external commands. Only use it when you trust subsequent tasks.',
      'confirm.acknowledge': 'I understand the risks and want to continue',
      'confirm.cancel': 'Cancel',
      'confirm.enable': 'Enable Full access',
      'auto.confirm.title': 'Enable Auto review (experimental)?',
      'auto.confirm.description': 'Auto review runs without a sandbox. Before every native tool call and PTC inner call, the same model as the current agent reviews whether to allow it; you approve or reject each call it denies. This feature is experimental: it can allow unsafe actions, deny useful work, and spend additional tokens.',
      'auto.confirm.acknowledge': 'I understand these risks and want to continue',
      'auto.confirm.enable': 'Enable Auto review',
      'close': 'Close',
    }

    const zh = {
      'title': '权限',
      'description': '选择新会话的默认权限模式',
      'loading': '加载中',
      'unavailable': '不可用',
      'preset.readOnly': '仅可查看',
      'preset.workspaceWrite': '工作区内修改',
      'preset.fullAccess': '完全权限',
      'preset.auto': '自动审查',
      'auto.badge': 'EXP',
      'auto.defaultDescription': '新会话无沙箱运行，并在每次工具调用执行前进行实验性审查。',
      'confirm.title': '确认启用完全权限？',
      'confirm.description': '启用完全权限后，新会话将减少确认步骤，并且可以直接执行更多操作，包括敏感操作、文件修改或外部命令。仅建议在你信任后续任务时使用。',
      'confirm.acknowledge': '我已了解风险，并愿意继续',
      'confirm.cancel': '取消',
      'confirm.enable': '启用完全权限',
      'auto.confirm.title': '确认启用自动审查（实验）？',
      'auto.confirm.description': '自动审查不使用沙箱。每次原生工具调用和 PTC 内层调用前，都会由与当前 agent 相同的模型进行审查；审查拒绝的调用由你批准或拒绝。此功能仍属实验性，可能误放行或误拒绝，并会消耗额外 token。',
      'auto.confirm.acknowledge': '我已了解这些风险，并愿意继续',
      'auto.confirm.enable': '启用自动审查',
      'close': '关闭',
    }

    /** Product labels for the configured presets this row can show. */
    const BUILTIN_LABELS = {
      'read-only': 'preset.readOnly',
      'workspace-write': 'preset.workspaceWrite',
      'danger-full-access': 'preset.fullAccess',
      [AUTO_PRESET]: 'preset.auto',
    }

    /** Translate a dictionary key without the slot locale seat. */
    function defaultTranslate(key) {
      return Object.prototype.hasOwnProperty.call(en, key) ? en[key] : key
    }

    /** Title-case a conventional kebab-case preset key, like the shipped row. */
    function displayPresetName(name) {
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) return name
      return name.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
    }

    /** Resolve one catalog option to its product label. */
    function presetLabel(option, t) {
      const key = BUILTIN_LABELS[option.value]
      if (key !== undefined) return t(key)
      return displayPresetName(option.name !== undefined ? option.name : option.value)
    }

    /**
     * Minimal immutable snapshot store shaped like a host observable, so the
     * slot's snapshot hooks and React both read the same object identities.
     */
    function createStore(initial) {
      let snapshot = initial
      const listeners = new Set()
      return {
        getSnapshot() { return snapshot },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set(next) {
          if (Object.is(next, snapshot)) return
          snapshot = next
          for (const listener of [...listeners]) listener()
        },
      }
    }

    const ROW_CSS = [
      '.dsh-ad-row{display:flex;align-items:center;gap:8px;padding:16px 0;border-bottom:.5px solid var(--dsw-alias-border-l2)}',
      '.dsh-ad-rowText{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;padding-right:48px}',
      '@media (max-width:767px){html:not([data-windows-titlebar]):not([data-platform="darwin"]) .dsh-ad-rowText{padding-right:16px}}',
      '.dsh-ad-title{font-size:14px;font-weight:400;line-height:22px;color:var(--dsw-alias-label-primary)}',
      '.dsh-ad-desc{font-size:12px;font-weight:400;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-ad-selector{display:inline-flex;align-items:center;gap:12px;height:36px;padding:0 14px;border:none;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);font:inherit;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary);cursor:pointer}',
      '@media (hover:hover){.dsh-ad-selector:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}}',
      '.dsh-ad-selector:disabled{cursor:default}',
      '.dsh-ad-chevron{flex:none}',
    ].join('')

    /**
     * Render the new-session Permission default selector, including the
     * experimental Auto review choice.
     * @param props - slot props: the locale `t` seat plus the injected forms.
     * @returns the settings row, or null when the host exposes no permission settings.
     */
    function PermissionRow(props) {
      const t = typeof props.t === 'function' ? props.t : defaultTranslate
      const permissionForm = props.permissionForm
      const autoForm = props.autoForm
      const catalogStore = props.catalog
      const refreshCatalog = props.refreshCatalog

      const permissionState = React.useSyncExternalStore(
        listener => permissionForm.subscribe(listener),
        () => permissionForm.getSnapshot(),
      )
      const autoState = React.useSyncExternalStore(
        listener => autoForm.subscribe(listener),
        () => autoForm.getSnapshot(),
      )
      const catalogState = React.useSyncExternalStore(
        listener => catalogStore.subscribe(listener),
        () => catalogStore.getSnapshot(),
      )

      const [open, setOpen] = React.useState(false)
      const [confirming, setConfirming] = React.useState(null)
      const [acknowledged, setAcknowledged] = React.useState(false)
      const [saving, setSaving] = React.useState(false)

      React.useEffect(() => {
        if (catalogState.value === null) void refreshCatalog()
        // One retry attempt per mount; live catalog changes arrive by subscription.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [])

      const catalog = catalogState.value !== null
        && Array.isArray(catalogState.value.options)
        && Array.isArray(catalogState.value.defaultOptions)
        ? catalogState.value
        : null
      const permissionValue = permissionState.value !== undefined && permissionState.value !== null
        ? permissionState.value.defaultPreset
        : undefined
      const autoAvailable = catalog !== null && catalog.options.some(option => option.value === AUTO_PRESET)
      const autoEnabled = autoState.value !== undefined && autoState.value !== null
        && autoState.value.enabled === true
      const current = autoEnabled && autoAvailable
        ? AUTO_PRESET
        : (typeof permissionValue === 'string' && permissionValue !== '' ? permissionValue : undefined)

      const options = []
      if (catalog !== null) {
        for (const option of catalog.defaultOptions) options.push({ value: option.value, name: option.name })
        if (autoAvailable) {
          const autoOption = catalog.options.find(option => option.value === AUTO_PRESET)
          options.push({ value: AUTO_PRESET, name: autoOption !== undefined ? autoOption.name : AUTO_PRESET })
        }
      }

      const writable = permissionState.writable === true
      const busy = saving || permissionState.status === 'loading' || !writable
      const label = (() => {
        const option = current !== undefined ? options.find(candidate => candidate.value === current) : undefined
        if (option !== undefined) return presetLabel(option, t)
        if (current !== undefined) {
          const key = BUILTIN_LABELS[current]
          return key !== undefined ? t(key) : displayPresetName(current)
        }
        return permissionState.status === 'loading' || catalogState.status === 'loading'
          ? t('loading')
          : t('unavailable')
      })()

      const applyPreset = async (preset) => {
        setSaving(true)
        try {
          if (preset === AUTO_PRESET) {
            await autoForm.set('enabled', true)
          } else {
            const cleared = await autoForm.set('enabled', false)
            if (cleared) await permissionForm.set('defaultPreset', preset)
          }
        } catch (_error) {
          // The shared forms reload their own Host state after a failed write.
        } finally {
          setSaving(false)
        }
      }

      if (permissionState.status === 'unavailable') return null

      const items = options.map(option => ({
        id: option.value,
        label: option.value === AUTO_PRESET
          ? `${presetLabel(option, t)} ${t('auto.badge')}`
          : presetLabel(option, t),
      }))

      const onSelect = (id) => {
        setOpen(false)
        if (id === current) return
        if (id === FULL_ACCESS_PRESET || id === AUTO_PRESET) {
          setAcknowledged(false)
          setConfirming(id)
          return
        }
        void applyPreset(id)
      }

      const confirmingAuto = confirming === AUTO_PRESET
      const confirmPrefix = confirmingAuto ? 'auto.confirm' : 'confirm'

      const row = h('div', { className: 'dsh-ad-row' },
        h('div', { className: 'dsh-ad-rowText' },
          h('div', { className: 'dsh-ad-title' }, t('title')),
          h('div', { className: 'dsh-ad-desc' }, t('description')),
        ),
        h(Menu, {
          open,
          onClose: () => { setOpen(false) },
          items,
          selectedId: current,
          onSelect,
          align: 'end',
          portal: true,
          anchor: h('button', {
            type: 'button',
            className: 'dsh-ad-selector',
            'aria-haspopup': 'menu',
            'aria-expanded': open,
            disabled: busy || options.length === 0,
            onClick: () => { setOpen(value => !value) },
          }, h('span', null, label), h(IconChevronDown, { className: 'dsh-ad-chevron' })),
        }),
      )

      const confirmation = h(RiskConfirmation, {
        open: confirming !== null,
        title: t(`${confirmPrefix}.title`),
        description: t(`${confirmPrefix}.description`),
        acknowledgeLabel: t(`${confirmPrefix}.acknowledge`),
        cancelLabel: t('confirm.cancel'),
        closeLabel: t('close'),
        confirmLabel: t(`${confirmPrefix}.enable`),
        acknowledged,
        disabled: busy,
        onAcknowledgedChange: setAcknowledged,
        onCancel: () => {
          setAcknowledged(false)
          setConfirming(null)
        },
        onConfirm: () => {
          const preset = confirming
          setAcknowledged(false)
          setConfirming(null)
          if (preset !== null) void applyPreset(preset)
        },
      })

      return h(React.Fragment, null,
        h('style', { key: 'styles' }, ROW_CSS),
        row,
        confirmation,
      )
    }

    /** The client plugin: locale dictionaries, catalog reader, row registration. */
    return {
      name: PACKAGE_NAME,
      inject: ['slots', 'configForms', 'locale', 'remote', 'remote.permissionPresets'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(LOCALE_NS, { zh, en }),
          'permission-auto-default: settings row dictionaries',
        )

        const catalogStore = createStore({ status: 'idle', value: null })
        let disposed = false
        const refreshCatalog = async () => {
          const held = catalogStore.getSnapshot()
          catalogStore.set({ status: 'loading', value: held.value })
          try {
            const response = await ctx.remote.permissionPresets.catalog()
            if (disposed) return
            catalogStore.set(response.ok
              ? { status: 'ready', value: response.value }
              : { status: 'error', value: null })
          } catch (_error) {
            if (!disposed) catalogStore.set({ status: 'error', value: null })
          }
        }

        ctx.effect(() => {
          void refreshCatalog()
          const stop = ctx.remote.$on(CATALOG_EVENT, () => { void refreshCatalog() })
          return () => {
            disposed = true
            stop()
          }
        }, 'permission-auto-default: permission catalog')

        const permissionForm = ctx.configForms.get(PERMISSION_ENTRY_ID)
        const autoForm = ctx.configForms.get(ENTRY_ID)

        const injected = () => ({
          permissionForm,
          autoForm,
          catalog: catalogStore,
          refreshCatalog,
        })

        ctx.slots.inject('settings.general.item', () => ctx.slots.register({
          name: 'settings.general.item',
          id: PERMISSION_ENTRY_ID,
          order: -20,
          // Lowest priority renders for a reused id, so this shadows the
          // shipped row instead of colliding with it.
          priority: -1,
          locale: LOCALE_NS,
          inject: injected,
        }, PermissionRow))
      },
    }
  },
})
