/**
 * Client half of dsh-permission-defaults.
 *
 * Shadows the shipped General-settings permission default row with the same id
 * at a lower priority. The row lists every live catalog option (configured
 * presets plus the official runtime Auto preset) and stores the chosen default
 * only in this plugin's own volatile config; it never writes the official
 * permission default, so no preset table is snapshotted into the profile.
 * A second row stores the new-session Agent Teams preference in the same
 * plugin-owned config form; the Host applies it through the public team
 * service without touching the official deployment config.
 */

window.__ModuleLoader__.load({
  id: 'dsh-permission-defaults',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const primitives = require('@deepseek-ai/dsh-client-ui-primitives')
    const Menu = primitives.Menu
    const RiskConfirmation = primitives.RiskConfirmation
    const IconChevronDown = primitives.IconChevronDownOutlineRegular

    const PACKAGE_NAME = 'dsh-permission-defaults'
    const ENTRY_ID = 'permission-defaults'
    const LOCALE_NS = 'permission-defaults'
    const AUTO_PRESET = 'auto'
    const FULL_ACCESS_PRESET = 'danger-full-access'
    const FOLLOW_VALUE = '__follow_official_default__'
    const CATALOG_EVENT = 'permission-presets/catalog-changed'
    const TEAM_FOLLOW_VALUE = '__follow_official_team_default__'
    const TEAM_ON_VALUE = 'on'
    const TEAM_OFF_VALUE = 'off'
    const TEAM_FIELD = 'defaultTeamMode'
    // DSH 0.3 groups General settings and renders this slot. DSH 0.2.2-rc.5
    // (and the legacy General group still rendered by 0.3) uses the older
    // flat slot name. The grouped slot is preferred when both are declared.
    const MODERN_SETTINGS_SLOT = 'settings.general.group.display.item'
    const LEGACY_SETTINGS_SLOT = 'settings.general.item'

    const en = {
      'title': 'Permission',
      'description': 'Choose the default permission mode for new sessions.',
      'followOfficial': 'Follow official default',
      'missingFallback': 'Saved mode {preset} is currently unavailable; new sessions follow the official default.',
      'loading': 'Loading',
      'unavailable': 'Unavailable',
      'preset.readOnly': 'Read Only',
      'preset.workspaceWrite': 'Workspace Write',
      'preset.fullAccess': 'Full access',
      'preset.auto': 'Auto review',
      'preset.confirmationUnavailable': 'This mode requires a risk confirmation that this settings row cannot display.',
      'auto.badge': 'EXP',
      'confirm.title': 'Enable Full access?',
      'confirm.description': 'Full access lets new sessions reduce confirmation steps and perform more actions directly, including sensitive operations, file changes, or external commands. Only use it when you trust subsequent tasks.',
      'confirm.acknowledge': 'I understand the risks and want to continue',
      'confirm.cancel': 'Cancel',
      'confirm.enable': 'Enable Full access',
      'auto.confirm.title': 'Enable Auto review (experimental)?',
      'auto.confirm.description': 'Auto review runs without a sandbox. DSH uses the configured review model to assess operations before execution; depending on the host version and settings, some safe operations may run without review, operations may be reviewed together, and denial handling may differ. This experimental feature may miss unsafe actions, deny useful work, or fail to complete a review, and may spend additional tokens.',
      'auto.confirm.acknowledge': 'I understand these risks and want to continue',
      'auto.confirm.enable': 'Enable Auto review',
      'close': 'Close',
      'team.title': 'Agent teamwork',
      'team.description': 'Choose whether new sessions start with Agent Teams enabled. Enabling it provides shared task tools and team coordination instructions for complex work, with higher token usage.',
      'team.followOfficial': 'Follow official default',
      'team.on': 'On by default',
      'team.off': 'Off by default',
      'team.invalid': 'Saved setting is invalid; following the official default',
      'effort.title': 'Default thinking level',
      'effort.description': 'When switching the main conversation to another model, choose its closest supported thinking level (ties choose the higher level). Manual level changes, side conversations and subagents keep their own selection. Unordered or unavailable capability data uses the official default.',
      'effort.followOfficial': 'Follow official default',
      'effort.off': 'Off', 'effort.minimal': 'Minimal', 'effort.low': 'Low',
      'effort.medium': 'Medium', 'effort.high': 'High', 'effort.xhigh': 'Extra high',
      'effort.max': 'Max', 'effort.highest-available': 'Highest supported level',
      'effort.invalid': 'Saved setting is invalid; following the official default',
    }

    const zh = {
      'title': '权限',
      'description': '选择新会话的默认权限模式。',
      'followOfficial': '跟随官方默认',
      'missingFallback': '当前保存的模式 {preset} 暂不可用，新会话将跟随官方默认。',
      'loading': '加载中',
      'unavailable': '不可用',
      'preset.readOnly': '仅可查看',
      'preset.workspaceWrite': '工作区内修改',
      'preset.fullAccess': '完全权限',
      'preset.auto': '自动审查',
      'preset.confirmationUnavailable': '此模式需要本设置项无法展示的风险确认。',
      'auto.badge': 'EXP',
      'confirm.title': '确认启用完全权限？',
      'confirm.description': '启用完全权限后，新会话将减少确认步骤，并且可以直接执行更多操作，包括敏感操作、文件修改或外部命令。仅建议在你信任后续任务时使用。',
      'confirm.acknowledge': '我已了解风险，并愿意继续',
      'confirm.cancel': '取消',
      'confirm.enable': '启用完全权限',
      'auto.confirm.title': '确认启用自动审查（实验）？',
      'auto.confirm.description': '自动审查不使用沙箱。DSH 会使用配置的审查模型在执行前评估操作；依宿主版本和设置，部分被认定为安全的操作可能跳过审查，多项操作可能合并审查，拒绝后的处理方式也可能不同。此功能仍属实验性，可能漏掉危险操作、误拒绝有用操作或审查失败，也可能消耗额外 token。',
      'auto.confirm.acknowledge': '我已了解这些风险，并愿意继续',
      'auto.confirm.enable': '启用自动审查',
      'close': '关闭',
      'team.title': '智能体团队协作',
      'team.description': '选择新会话默认是否开启智能体团队协作。开启后会启用共享任务板与团队协作指令，有助于处理复杂任务，但会增加 token 开销。',
      'team.followOfficial': '跟随官方默认',
      'team.on': '默认开启',
      'team.off': '默认关闭',
      'team.invalid': '已保存的设置无效，将跟随官方默认',
      'effort.title': '默认思考强度',
      'effort.description': '主对话切换模型时选用最接近的可用思考强度（等距取较高档）。同模型手动切档、侧边对话及子代理不受影响；能力数据无可靠顺序或暂不可用时跟随官方默认。',
      'effort.followOfficial': '跟随官方默认',
      'effort.off': '关闭', 'effort.minimal': '极低', 'effort.low': '低',
      'effort.medium': '中', 'effort.high': '高', 'effort.xhigh': '极高',
      'effort.max': '最大', 'effort.highest-available': '此模型最高可用档',
      'effort.invalid': '已保存的设置无效，将跟随官方默认',
    }

    const BUILTIN_LABELS = {
      'read-only': 'preset.readOnly',
      'workspace-write': 'preset.workspaceWrite',
      'danger-full-access': 'preset.fullAccess',
      [AUTO_PRESET]: 'preset.auto',
    }

    function defaultTranslate(key) {
      return Object.prototype.hasOwnProperty.call(en, key) ? en[key] : key
    }

    function displayPresetName(name) {
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) return name
      return name.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
    }

    function presetLabel(option, t) {
      const key = BUILTIN_LABELS[option.value]
      if (key !== undefined) return t(key)
      return displayPresetName(option.name !== undefined ? option.name : option.value)
    }

    // Newer hosts can mark a catalog option as requiring a risk dialog.
    // This row has explicit, localized confirmation copy only for built-in
    // Full access and Auto. Never offer an unknown required-confirmation mode
    // as an unconfirmed direct write. Older catalogs without this marker and
    // ordinary third-party modes keep their existing selection behavior.
    function hasKnownConfirmation(value) {
      return value === FULL_ACCESS_PRESET || value === AUTO_PRESET
    }

    function canChoosePreset(option) {
      return option !== undefined && (option.requiresConfirmation !== true || hasKnownConfirmation(option.value))
    }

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
      '.dsh-pd-row{display:flex;align-items:center;gap:8px;padding:16px 0;border-bottom:.5px solid var(--dsw-alias-border-l2)}',
      '.dsh-pd-rowText{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;padding-right:48px}',
      '@media (max-width:767px){html:not([data-windows-titlebar]):not([data-platform="darwin"]) .dsh-pd-rowText{padding-right:16px}}',
      '.dsh-pd-title{font-size:14px;font-weight:400;line-height:22px;color:var(--dsw-alias-label-primary)}',
      '.dsh-pd-desc{font-size:12px;font-weight:400;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-pd-selector{display:inline-flex;align-items:center;gap:12px;height:36px;padding:0 14px;border:none;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);font:inherit;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary);cursor:pointer}',
      '@media (hover:hover){.dsh-pd-selector:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}}',
      '.dsh-pd-selector:disabled{cursor:default}',
      '.dsh-pd-chevron{flex:none}',
    ].join('')

    // A legacy-slot copy stays mounted only while the grouped settings slot is
    // unavailable. Both slots are rendered by DSH 0.3, so the legacy copy must
    // step aside there or the same two rows would appear twice. Only the
    // wrapper owns the conditional hook; Row mounts and unmounts normally.
    function hideWhenGrouped(Row) {
      return function LegacySettingsRow(props) {
        const grouped = React.useSyncExternalStore(
          listener => props.groupedSettings.subscribe(listener),
          () => props.groupedSettings.getSnapshot(),
        )
        return grouped ? null : h(Row, props)
      }
    }

    function PermissionRow(props) {
      const t = typeof props.t === 'function' ? props.t : defaultTranslate
      const ownForm = props.ownForm
      const catalogStore = props.catalog
      const refreshCatalog = props.refreshCatalog

      const ownState = React.useSyncExternalStore(
        listener => ownForm.subscribe(listener),
        () => ownForm.getSnapshot(),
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
        ? catalogState.value
        : null
      const options = catalog !== null
        ? catalog.options.filter(option => option !== null && typeof option === 'object' && typeof option.value === 'string')
        : []
      const configuredRaw = ownState.value !== undefined && ownState.value !== null
        && typeof ownState.value.defaultPreset === 'string'
        ? ownState.value.defaultPreset.trim()
        : ''
      const configuredAvailable = configuredRaw !== '' && options.some(option => option.value === configuredRaw)
      const missing = configuredRaw !== '' && catalog !== null && !configuredAvailable
      const officialDefault = catalog !== null && typeof catalog.defaultPreset === 'string' ? catalog.defaultPreset : ''
      const officialOption = options.find(option => option.value === officialDefault)
      const currentOption = configuredAvailable
        ? options.find(option => option.value === configuredRaw)
        : officialOption
      const selectedId = configuredAvailable ? configuredRaw : FOLLOW_VALUE

      const followLabel = officialDefault !== ''
        ? t('followOfficial') + ' · ' + (officialOption !== undefined ? presetLabel(officialOption, t) : displayPresetName(officialDefault))
        : t('followOfficial')

      const label = missing
        ? displayPresetName(configuredRaw) + ' (' + t('unavailable') + ')'
        : configuredAvailable && currentOption !== undefined
          ? presetLabel(currentOption, t)
          : catalog !== null
            ? followLabel
            : catalogState.status === 'loading' || ownState.status === 'loading'
              ? t('loading')
              : t('unavailable')

      const desc = t('description') + (missing
        ? ' ' + t('missingFallback').replace('{preset}', displayPresetName(configuredRaw))
        : '')

      const writable = ownState.writable === true
      const busy = saving || ownState.status === 'loading' || !writable || catalogState.status !== 'ready' || catalog === null

      const applyPreset = async (value) => {
        setSaving(true)
        try {
          await ownForm.set('defaultPreset', value)
        } catch (_error) {
          // The shared form reloads its Host state after a failed write.
        } finally {
          setSaving(false)
        }
      }

      if (ownState.status === 'unavailable') return null

      const items = [{ id: FOLLOW_VALUE, label: followLabel }]
      for (const option of options) {
        const labelText = option.value === AUTO_PRESET
          ? presetLabel(option, t) + ' ' + t('auto.badge')
          : presetLabel(option, t)
        items.push({ id: option.value, label: labelText,
          ...canChoosePreset(option) ? {} : { disabled: true, disabledReason: t('preset.confirmationUnavailable') },
        })
      }

      // Menu and dialog callbacks may still hold an earlier React render.
      // Recheck the current catalog store before accepting a selection; a
      // refresh keeps its old value while loading, which is not authorization.
      const liveSelectableOption = (id) => {
        const latest = catalogStore.getSnapshot()
        if (latest.status !== 'ready' || !Array.isArray(latest.value?.options)) return undefined
        return latest.value.options.find(option => option !== null && typeof option === 'object' && option.value === id)
      }

      const onSelect = (id) => {
        setOpen(false)
        if (id === selectedId && !missing) return
        const option = liveSelectableOption(id)
        if (id !== FOLLOW_VALUE && !canChoosePreset(option)) return
        if (hasKnownConfirmation(id)) {
          setAcknowledged(false)
          setConfirming(id)
          return
        }
        void applyPreset(id === FOLLOW_VALUE ? '' : id)
      }

      const confirmingAuto = confirming === AUTO_PRESET
      const confirmPrefix = confirmingAuto ? 'auto.confirm' : 'confirm'

      const row = h('div', { className: 'dsh-pd-row' },
        h('div', { className: 'dsh-pd-rowText' },
          h('div', { className: 'dsh-pd-title' }, t('title')),
          h('div', { className: 'dsh-pd-desc' }, desc),
        ),
        h(Menu, {
          open,
          onClose: () => { setOpen(false) },
          items,
          selectedId,
          onSelect,
          align: 'end',
          portal: true,
          anchor: h('button', {
            type: 'button',
            className: 'dsh-pd-selector',
            'aria-haspopup': 'menu',
            'aria-expanded': open,
            disabled: busy || options.length === 0,
            onClick: () => { setOpen(value => !value) },
          }, h('span', null, label), h(IconChevronDown, { className: 'dsh-pd-chevron' })),
        }),
      )

      const confirmation = h(RiskConfirmation, {
        open: confirming !== null,
        title: t(confirmPrefix + '.title'),
        description: t(confirmPrefix + '.description'),
        acknowledgeLabel: t(confirmPrefix + '.acknowledge'),
        cancelLabel: t('confirm.cancel'),
        closeLabel: t('close'),
        confirmLabel: t(confirmPrefix + '.enable'),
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
          // A catalog may change while the dialog is open (bundle reload).
          // Do not save a choice that the current catalog no longer offers.
          if (preset !== null && canChoosePreset(liveSelectableOption(preset))) void applyPreset(preset)
        },
      })

      return h(React.Fragment, null,
        h('style', { key: 'styles' }, ROW_CSS),
        row,
        confirmation,
      )
    }

    function TeamDefaultRow(props) {
      const t = typeof props.t === 'function' ? props.t : defaultTranslate
      const ownForm = props.ownForm
      const ownState = React.useSyncExternalStore(
        listener => ownForm.subscribe(listener),
        () => ownForm.getSnapshot(),
      )

      const [open, setOpen] = React.useState(false)
      const [saving, setSaving] = React.useState(false)

      const configured = ownState.value !== undefined && ownState.value !== null
        && typeof ownState.value[TEAM_FIELD] === 'string'
        ? ownState.value[TEAM_FIELD].trim()
        : ''
      const recognized = configured === '' || configured === TEAM_ON_VALUE || configured === TEAM_OFF_VALUE
      const invalid = !recognized
      const selectedId = invalid || configured === ''
        ? TEAM_FOLLOW_VALUE
        : configured === TEAM_ON_VALUE ? TEAM_ON_VALUE : TEAM_OFF_VALUE
      const label = invalid
        ? t('team.invalid')
        : selectedId === TEAM_ON_VALUE
          ? t('team.on')
          : selectedId === TEAM_OFF_VALUE ? t('team.off') : t('team.followOfficial')

      const writable = ownState.writable === true
      const busy = saving || ownState.status === 'loading' || !writable

      const applyMode = async (value) => {
        setSaving(true)
        try {
          await ownForm.set(TEAM_FIELD, value)
        } catch (_error) {
          // The shared form reloads its Host state after a failed write.
        } finally {
          setSaving(false)
        }
      }

      if (ownState.status === 'unavailable') return null

      const items = [
        { id: TEAM_FOLLOW_VALUE, label: t('team.followOfficial') },
        { id: TEAM_ON_VALUE, label: t('team.on') },
        { id: TEAM_OFF_VALUE, label: t('team.off') },
      ]

      const onSelect = (id) => {
        setOpen(false)
        if (id === selectedId && !invalid) return
        void applyMode(id === TEAM_FOLLOW_VALUE ? '' : id)
      }

      return h(React.Fragment, null,
        h('style', { key: 'styles' }, ROW_CSS),
        h('div', { className: 'dsh-pd-row' },
          h('div', { className: 'dsh-pd-rowText' },
            h('div', { className: 'dsh-pd-title' }, t('team.title')),
            h('div', { className: 'dsh-pd-desc' }, t('team.description')),
          ),
          h(Menu, {
            open,
            onClose: () => { setOpen(false) },
            items,
            selectedId,
            onSelect,
            align: 'end',
            portal: true,
            anchor: h('button', {
              type: 'button',
              className: 'dsh-pd-selector',
              'aria-haspopup': 'menu',
              'aria-expanded': open,
              disabled: busy,
              onClick: () => { setOpen(value => !value) },
            }, h('span', null, label), h(IconChevronDown, { className: 'dsh-pd-chevron' })),
          }),
        ),
      )
    }

    // Catalog identifiers are provider-owned; these are display-policy ranks,
    // not claims about equal numerical reasoning budgets between providers.
    const EFFORT_FIELD = 'defaultReasoningEffort'
    const EFFORT_FOLLOW = '__follow_official_reasoning_default__'
    const EFFORT_HIGHEST = 'highest-available'
    const EFFORT_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
    const EFFORT_ALIASES = Object.freeze({
      none: 'off', disabled: 'off', minimum: 'minimal', med: 'medium',
      'extra-high': 'xhigh', extra_high: 'xhigh', extrahigh: 'xhigh', maximum: 'max',
    })
    // Optional, read-only interoperability seam exported by Model Switch for
    // exact active configuration-group twin routes. Never infer a twin from
    // provider names or mutate the source-route resolver.
    const MS_SOURCE_ROUTE = Symbol.for('dsh-model-switch.directory.source-route')
    const RESOLVER_DECORATOR = Symbol.for('dsh-model-directory.resolver-decorator.v1')
    const OFF_HIDDEN_PROVIDERS = new Set(['deepseek-account', 'deepseek-official'])
    const effortRank = id => EFFORT_LEVELS.indexOf(Object.hasOwn(EFFORT_ALIASES, id) ? EFFORT_ALIASES[id] : id)
    const validEffortPreference = value => value === '' || value === EFFORT_HIGHEST || EFFORT_LEVELS.includes(value)

    function EffortDefaultRow(props) {
      const t = typeof props.t === 'function' ? props.t : defaultTranslate
      const ownForm = props.ownForm
      const ownState = React.useSyncExternalStore(listener => ownForm.subscribe(listener), () => ownForm.getSnapshot())
      const [open, setOpen] = React.useState(false)
      const [saving, setSaving] = React.useState(false)
      const configured = typeof ownState.value?.[EFFORT_FIELD] === 'string' ? ownState.value[EFFORT_FIELD] : ''
      const valid = validEffortPreference(configured)
      const selectedId = valid && configured ? configured : EFFORT_FOLLOW
      const label = !valid ? t('effort.invalid') : selectedId === EFFORT_FOLLOW
        ? t('effort.followOfficial') : t('effort.' + selectedId)
      const busy = saving || ownState.status === 'loading' || ownState.writable !== true
      if (ownState.status === 'unavailable') return null
      const options = [EFFORT_FOLLOW, ...EFFORT_LEVELS, EFFORT_HIGHEST]
      const onSelect = async id => {
        setOpen(false)
        if (!options.includes(id) || (valid && id === selectedId)) return
        const latest = ownForm.getSnapshot()
        if (latest.status !== 'ready' || latest.writable !== true) return
        setSaving(true)
        try { await ownForm.set(EFFORT_FIELD, id === EFFORT_FOLLOW ? '' : id) }
        catch (_error) { /* shared form reloads after failure */ }
        finally { setSaving(false) }
      }
      return h(React.Fragment, null,
        h('style', { key: 'styles' }, ROW_CSS),
        h('div', { className: 'dsh-pd-row' },
          h('div', { className: 'dsh-pd-rowText' },
            h('div', { className: 'dsh-pd-title' }, t('effort.title')),
            h('div', { className: 'dsh-pd-desc' }, t('effort.description')),
          ),
          h(Menu, {
            open, onClose: () => { setOpen(false) }, selectedId, onSelect,
            items: options.map(id => ({ id, label: id === EFFORT_FOLLOW ? t('effort.followOfficial') : t('effort.' + id) })),
            align: 'end', portal: true,
            anchor: h('button', {
              type: 'button', className: 'dsh-pd-selector', 'aria-haspopup': 'menu',
              'aria-expanded': open, disabled: busy, onClick: () => { setOpen(value => !value) },
            }, h('span', null, label), h(IconChevronDown, { className: 'dsh-pd-chevron' })),
          }),
        ),
      )
    }

    // Only exact IDs from the advertised target model may be submitted. Unknown
    // labels are not assigned numerical budgets. The host LlmModelReasoningInfo
    // contract orders efforts from least to greatest; normalize custom labels
    // by ordinal position, using known anchors when available. Contradictory
    // or malformed metadata follows the host.
    function resolveEffort(provider, reasoning, desired) {
      if (!desired || !validEffortPreference(desired) || !Array.isArray(reasoning?.efforts)) return undefined
      const all = reasoning.efforts
      if (all.some(row => !row || typeof row.id !== 'string' || !row.id) || new Set(all.map(row => row.id)).size !== all.length) return undefined
      const offered = all.filter(row => !OFF_HIDDEN_PROVIDERS.has(provider) || row.id !== 'off' || reasoning.defaultEffort === 'off')
      if (offered.length === 0) return undefined
      if (desired !== EFFORT_HIGHEST && offered.some(row => row.id === desired)) return desired
      const ranks = offered.map(row => effortRank(row.id))
      const anchors = ranks.flatMap((rank, index) => rank < 0 ? [] : [{ rank, index }])
      if (anchors.some((anchor, index) => index > 0 && anchors[index - 1].rank > anchor.rank)) return undefined
      if (desired === EFFORT_HIGHEST) {
        // In-model ranking is guaranteed by the official catalog contract;
        // highest remains meaningful even if an adapter names extra levels
        // beyond our cross-model display scale.
        return offered.at(-1).id
      }
      if (ranks.includes(-1)) {
        if (anchors.some((anchor, index) => index > 0 && anchors[index - 1].rank >= anchor.rank)) return undefined
        if (ranks.length === 1) return offered[0].id
        if (anchors.length === 0) {
          anchors.push({ rank: 0, index: 0 }, { rank: EFFORT_LEVELS.length - 1, index: ranks.length - 1 })
        }
        // Interpolate the ordinal ladder between known anchors, normalizing
        // open ends to the standard display range if there is space. An
        // unrankable custom effort beyond an extreme known anchor cannot
        // improve on that anchor for a standard target inside the range.
        if (anchors[0].index > 0 && anchors[0].rank > 0) anchors.unshift({ rank: 0, index: 0 })
        if (anchors.at(-1).index < ranks.length - 1 && anchors.at(-1).rank < EFFORT_LEVELS.length - 1) {
          anchors.push({ rank: EFFORT_LEVELS.length - 1, index: ranks.length - 1 })
        }
        for (let i = 1; i < anchors.length; i++) {
          const left = anchors[i - 1]
          const right = anchors[i]
          for (let j = left.index; j <= right.index; j++) {
            ranks[j] = left.rank + (right.rank - left.rank) * (j - left.index) / (right.index - left.index)
          }
        }
      }
      const target = effortRank(desired)
      let best = ranks.findIndex(rank => rank >= 0)
      if (best < 0) return undefined
      for (let i = best + 1; i < ranks.length; i++) {
        if (ranks[i] < 0) continue
        const difference = Math.abs(ranks[i] - target) - Math.abs(ranks[best] - target)
        if (difference < -1e-9 || (Math.abs(difference) <= 1e-9 && ranks[i] > ranks[best])) best = i
      }
      return offered[best].id
    }

    // Patch a single object, not a prototype or the transport. Cordis traces
    // service calls through receiver proxies, so retain the method descriptor's
    // actual function and pass the original call receiver. Restore only while
    // our exact installed descriptor is still the owner.
    function withoutInactiveResolvers(before) {
      const visited = new Set()
      let descriptor = before
      for (let i = 0; i < 64; i++) {
        if (descriptor === undefined) return undefined
        const fn = descriptor.value
        if (typeof fn !== 'function' || visited.has(fn)) return descriptor
        visited.add(fn)
        try {
          const meta = Object.getOwnPropertyDescriptor(fn, RESOLVER_DECORATOR)?.value
          if (meta?.key !== 'directoryFor' || typeof meta.isActive !== 'function' || meta.isActive() !== false
            || !Object.hasOwn(meta, 'previous')) return descriptor
          const previous = meta.previous
          if (previous !== undefined && (previous === null || typeof previous !== 'object')) return descriptor
          descriptor = previous
        } catch (_error) { return descriptor }
      }
      return descriptor // bounded even if a third-party chain is malformed
    }

    function patchMethod(target, key, create, resolverActive) {
      const actualBefore = Object.getOwnPropertyDescriptor(target, key)
      if (actualBefore && !actualBefore.configurable) return undefined
      const cooperate = key === 'directoryFor' && typeof resolverActive === 'function'
      const before = cooperate ? withoutInactiveResolvers(actualBefore) : actualBefore
      let found = before
      for (let proto = Object.getPrototypeOf(target); !found && proto; proto = Object.getPrototypeOf(proto)) {
        found = Object.getOwnPropertyDescriptor(proto, key)
      }
      if (!found || typeof found.value !== 'function' || (before && !before.configurable)) return undefined
      const wrapper = create(found.value)
      if (cooperate) Object.defineProperty(wrapper, RESOLVER_DECORATOR, {
        value: Object.freeze({ key: 'directoryFor', previous: before && Object.freeze({ ...before }), isActive: resolverActive }),
      })
      const installed = { value: wrapper, configurable: true, enumerable: before?.enumerable ?? false, writable: true }
      Object.defineProperty(target, key, installed)
      const owns = () => {
        const live = Object.getOwnPropertyDescriptor(target, key)
        return live?.value === wrapper && live.configurable === installed.configurable
          && live.enumerable === installed.enumerable && live.writable === installed.writable
      }
      return {
        raw: found.value, owns,
        restore() {
          if (!owns()) return
          const previous = cooperate ? withoutInactiveResolvers(before) : before
          if (previous) Object.defineProperty(target, key, previous)
          else Reflect.deleteProperty(target, key)
        },
      }
    }

    function installEffortDefaults(ctx, ownForm) {
      ctx.inject(['sessions', 'modelDirectories'], scope => {
        scope.effect(() => {
          const sessions = scope.sessions
          const models = scope.modelDirectories
          if (typeof sessions?.list?.getSnapshot !== 'function' || typeof sessions?.list?.subscribe !== 'function'
            || typeof sessions?.binding !== 'function' || typeof sessions?.subagentAddress !== 'function'
            || typeof models?.catalogState?.getSnapshot !== 'function') return
          let active = true
          // The older MS projection has no source marker. Its publicly stored
          // exact group entries can identify a known legacy twin, in which case
          // this directory is left native until both plugins are upgraded.
          let msForm
          try { msForm = scope.configForms?.get('model-switch') } catch (_error) { /* optional */ }
          const records = new Map()
          const owners = new WeakMap()
          let resolverPatch
          const sameRoute = (a, b) => !!a && !!b && a.provider === b.provider && a.model === b.model
          const validRoute = a => typeof a?.provider === 'string' && a.provider !== '' && typeof a?.model === 'string' && a.model !== ''
          const sourceFor = (directory, route) => {
            if (!validRoute(route)) return undefined
            try {
              const resolve = directory[MS_SOURCE_ROUTE]
              if (typeof resolve !== 'function') return undefined
              const source = resolve(route)
              return validRoute(source) && source.model === route.model ? source : undefined
            } catch (_error) { return undefined }
          }
          const sameVisibleRoute = (directory, a, b) => sameRoute(a, b)
            || sameRoute(sourceFor(directory, a), b) || sameRoute(a, sourceFor(directory, b))
            || sameRoute(sourceFor(directory, a), sourceFor(directory, b))
          const aliasKey = route => validRoute(route) ? JSON.stringify([route.provider, route.model]) : ''
          const unresolvedLegacyTwin = (directory, raw) => {
            try {
              const snapshot = msForm?.getSnapshot()
              const groups = snapshot?.value?.configGroups
              if (!Array.isArray(groups)) return false
              return [raw.current, raw.pending].some(route => {
                if (!validRoute(route) || sourceFor(directory, route) !== undefined) return false
                return groups.some(group => {
                  const id = typeof group?.groupId === 'string' ? group.groupId.trim() : ''
                  return /^[A-Za-z0-9_-]{1,32}$/.test(id) && !id.toLowerCase().endsWith('-vision')
                    && typeof group.mainProvider === 'string' && group.mainProvider.trim() !== ''
                    && group.mainModel === route.model
                    && (route.provider === 'ms-' + id || route.provider === 'ms-' + id + '-vision')
                })
              })
            } catch (_error) { return false }
          }
          const trustedBinding = (id, requireOpen) => {
            try {
              if (!active || typeof id !== 'string' || !id) return undefined
              const list = sessions.list.getSnapshot()
              if (list?.phase !== 'ready' || !Array.isArray(list.ids) || !list.ids.includes(id)
                || !Object.hasOwn(list.byId ?? {}, id)) return undefined
              const row = list.byId[id]
              if (!row || row.id !== id || row.origin !== undefined || row.parentId !== undefined || row.parentSessionId !== undefined
                || sessions.subagentAddress(id) !== undefined) return undefined
              const binding = sessions.binding(id)
              if (!binding || binding.sessionId !== id || binding.session?.sessionId !== id) return undefined
              const snap = binding.session.getSnapshot()
              if (!snap || snap.sessionId !== id || snap.removed !== false || snap.subagent !== null
                || (requireOpen && snap.openState !== 'open')) return undefined
              return binding
            } catch (_error) { return undefined }
          }
          const getPreference = () => {
            try {
              const state = ownForm.getSnapshot()
              const choice = state.status === 'ready' ? state.value?.[EFFORT_FIELD] : undefined
              return typeof choice === 'string' && validEffortPreference(choice) ? choice : ''
            } catch (_error) { return '' }
          }
          const liveCatalog = raw => {
            try {
              const catalog = models.catalogState.getSnapshot()
              // The native directory uses the shared catalog groups reference;
              // an older or partial snapshot must never supply a replacement.
              if (catalog?.status !== 'ready' || !Array.isArray(catalog.value?.groups)
                || catalog.value.groups !== raw?.groups || !['ready', 'selecting'].includes(raw.status)) return undefined
              return catalog
            } catch (_error) { return undefined }
          }
          const targetEffort = (catalog, route, preference) => {
            if (!validRoute(route)) return undefined
            const groups = catalog.value.groups.filter(group => group?.id === route.provider && Array.isArray(group.models))
            if (groups.length !== 1) return undefined
            const matches = groups[0].models.filter(model => model?.id === route.model)
            if (matches.length !== 1) return undefined
            return resolveEffort(route.provider, matches[0].reasoning, preference)
          }
          const notify = record => {
            for (const listener of [...record.listeners]) {
              try { listener() } catch (_error) { /* no failure propagates to host */ }
            }
          }
          const retire = record => {
            record.enabled = false
            for (const patch of record.patches.reverse()) {
              try { patch.restore() } catch (_error) { /* another owner may remain */ }
            }
            notify(record)
            record.listeners.clear()
            records.delete(record.binding)
            owners.delete(record.directory)
          }
          const ensureDirectory = (id, directory) => {
            const binding = trustedBinding(id, false)
            if (!binding || !directory || typeof directory !== 'object' || !directory.store) return
            const old = records.get(binding)
            if (old?.directory === directory) return
            if (old) retire(old)
            if (owners.has(directory)) return // directory reused across a binding: fail open
            const record = { id, binding, directory, enabled: true, patches: [], listeners: new Set(), memo: undefined }
            const allowed = () => active && record.enabled && trustedBinding(id, true) === binding
              && record.patches.every(patch => patch.owns())
            try {
              const snapshotPatch = patchMethod(directory.store, 'getSnapshot', rawGet => function (...args) {
                const raw = Reflect.apply(rawGet, this, args)
                try {
                  const preference = getPreference()
                  if (!preference || !allowed() || !validRoute(raw?.current) || unresolvedLegacyTwin(directory, raw)) return raw
                  const catalog = liveCatalog(raw)
                  if (!catalog) return raw
                  const aliases = [sourceFor(directory, raw.current), sourceFor(directory, raw.pending)]
                  const aliasesKey = JSON.stringify(aliases.map(aliasKey))
                  const memo = record.memo
                  if (memo?.raw === raw && memo.catalog === catalog && memo.preference === preference && memo.aliasesKey === aliasesKey) return memo.view
                  let changed = false
                  const groups = raw.groups.map(group => {
                    let groupChanged = false
                    const nextModels = group.models.map(model => {
                      const route = { provider: group.id, model: model.id }
                      if (sameRoute(route, raw.current) || sameRoute(route, raw.pending) || aliases.some(alias => sameRoute(route, alias))) return model
                      const effective = targetEffort(catalog, route, preference)
                      if (effective === undefined || effective === model.reasoning.defaultEffort) return model
                      groupChanged = true
                      return { ...model, reasoning: { ...model.reasoning, defaultEffort: effective } }
                    })
                    if (!groupChanged) return group
                    changed = true
                    return { ...group, models: nextModels }
                  })
                  const view = changed ? { ...raw, groups } : raw
                  record.memo = { raw, catalog, preference, aliasesKey, view }
                  return view
                } catch (_error) { return raw }
              })
              if (!snapshotPatch) return
              record.patches.push(snapshotPatch)
              const selectPatch = patchMethod(directory, 'select', rawSelect => function (selection, ...rest) {
                let choice = selection
                try {
                  const preference = getPreference()
                  if (preference && allowed() && validRoute(selection) && !('reasoningEffort' in selection)) {
                    const raw = Reflect.apply(snapshotPatch.raw, directory.store, [])
                    const previous = raw?.pending ?? raw?.current
                    if (validRoute(previous) && !unresolvedLegacyTwin(directory, raw) && !sameVisibleRoute(directory, previous, selection)) {
                      const catalog = liveCatalog(raw)
                      const effective = catalog && targetEffort(catalog, selection, preference)
                      if (effective !== undefined) choice = { ...selection, reasoningEffort: effective }
                    }
                  }
                } catch (_error) { /* unknown metadata follows native selection */ }
                // Exactly one original submission; preserve rejection/throw.
                return Reflect.apply(rawSelect, this, [choice, ...rest])
              })
              if (!selectPatch) { retire(record); return }
              record.patches.push(selectPatch)
              const subscribePatch = patchMethod(directory.store, 'subscribe', rawSubscribe => function (listener, ...rest) {
                const unsubscribe = Reflect.apply(rawSubscribe, this, [listener, ...rest])
                if (typeof unsubscribe !== 'function' || !record.enabled || typeof listener !== 'function') return unsubscribe
                record.listeners.add(listener)
                return () => { record.listeners.delete(listener); return unsubscribe() }
              })
              if (!subscribePatch) { retire(record); return }
              record.patches.push(subscribePatch)
              records.set(binding, record)
              owners.set(directory, record)
            } catch (_error) { retire(record) }
          }
          try {
            resolverPatch = patchMethod(models, 'directoryFor', original => function (id, ...rest) {
              const directory = Reflect.apply(original, this, [id, ...rest])
              if (active) ensureDirectory(id, directory)
              return directory
            }, () => active)
          } catch (_error) { return }
          if (!resolverPatch) return
          // Recover already-materialized roots (for example after enabling this
          // plugin with a composer open). Never retain a new Session binding.
          const scan = () => {
            if (!active) return
            try {
              for (const record of [...records.values()]) {
                if (sessions.binding(record.id) !== record.binding) retire(record)
                else notify(record)
              }
              const list = sessions.list.getSnapshot()
              if (list?.phase !== 'ready' || !Array.isArray(list.ids) || !resolverPatch.owns()) return
              for (const id of list.ids) {
                const binding = trustedBinding(id, false)
                if (!binding || records.has(binding)) continue
                try { models.directoryFor(id) } catch (_error) { /* binding may retire */ }
              }
            } catch (_error) { /* host may be recomposing */ }
          }
          let stopList, stopForm, stopMsForm
          const dispose = () => {
            active = false
            try { stopList?.() } catch (_error) {}
            try { stopForm?.() } catch (_error) {}
            try { stopMsForm?.() } catch (_error) {}
            for (const record of [...records.values()]) retire(record)
            try { resolverPatch.restore() } catch (_error) {}
          }
          try {
            stopList = sessions.list.subscribe(scan)
            stopForm = ownForm.subscribe(() => { for (const record of records.values()) notify(record) })
            if (typeof msForm?.subscribe === 'function') stopMsForm = msForm.subscribe(() => { for (const record of records.values()) notify(record) })
            scan()
          } catch (_error) { dispose(); return }
          return dispose
        }, 'permission-defaults: session-local model effort defaults')
      })
    }

    /**
     * Reconcile the public session-list snapshot after a new root appears.
     * Host initialization is authoritative; this only asks the official client
     * service to pull the current list so consumers of projectionsBySession
     * (notably dsh-better-sidebar's task board) observe an already-saved mode.
     */
    function installSessionListReconcile(ctx) {
      ctx.inject(['sessions'], (scope) => {
        scope.effect(() => {
          const sessions = scope.sessions
          if (typeof sessions?.refresh !== 'function'
            || typeof sessions.list?.getSnapshot !== 'function'
            || typeof sessions.list?.subscribe !== 'function') return

          let stopped = false
          let primed = false
          let known = new Set()
          let active = false
          let followupRequested = false
          let followupUsed = false
          const pendingIds = new Set()
          // Roots whose latest list-snapshot observation had enabled === true.
          const observedOn = new Set()
          // Roots already asked to reconcile during the current missing gap.
          const healing = new Set()

          const isRootRow = (snapshot, id) => {
            const row = snapshot?.byId?.[id]
            if (row === null || typeof row !== 'object') return false
            return row.origin !== 'subagent' && row.origin !== 'side' && row.parentId === undefined
          }

          const agentTeamOf = (snapshot, id) => {
            const values = snapshot?.projectionsBySession?.[id]?.values
            if (values === null || typeof values !== 'object') return undefined
            return values.agentTeam
          }

          const hasTeamProjection = (snapshot, id) => agentTeamOf(snapshot, id) !== undefined

          // Remember only what the Host's list snapshot explicitly states: on,
          // or off. An explicit off clears the memory, so a deliberately
          // disabled root is never treated as a regression.
          const observeTeam = (snapshot, id) => {
            const team = agentTeamOf(snapshot, id)
            if (team === undefined) return false
            healing.delete(id)
            if (team !== null && typeof team === 'object' && team.enabled === true) observedOn.add(id)
            else observedOn.delete(id)
            return true
          }

          const runRefresh = () => {
            if (stopped || active) return
            active = true
            void Promise.resolve()
              .then(() => sessions.refresh())
              .catch(() => {})
              .then(() => {
                active = false
                if (stopped) return
                let missing = false
                try {
                  const snapshot = sessions.list.getSnapshot()
                  for (const id of pendingIds) {
                    if (!hasTeamProjection(snapshot, id)) { missing = true; break }
                  }
                } catch (_error) {
                  missing = true
                }
                const again = followupRequested || missing
                followupRequested = false
                pendingIds.clear()
                if (again && !followupUsed) {
                  followupUsed = true
                  runRefresh()
                } else {
                  followupUsed = false
                  scan()
                }
              })
          }

          const requestRefresh = (ids) => {
            if (stopped) return
            for (const id of ids) pendingIds.add(id)
            if (active) {
              followupRequested = true
              return
            }
            followupUsed = false
            runRefresh()
          }

          const scan = () => {
            if (stopped) return
            let snapshot
            try { snapshot = sessions.list.getSnapshot() } catch (_error) { return }
            if (snapshot === null || typeof snapshot !== 'object' || snapshot.phase !== 'ready') return
            const ids = Array.isArray(snapshot.ids) ? snapshot.ids : []
            if (!primed) {
              known = new Set(ids)
              for (const id of ids) if (isRootRow(snapshot, id)) observeTeam(snapshot, id)
              primed = true
              return
            }
            const present = new Set(ids)
            for (const id of [...observedOn]) if (!present.has(id)) observedOn.delete(id)
            for (const id of [...healing]) if (!present.has(id)) healing.delete(id)

            const targets = []
            for (const id of ids) {
              const root = isRootRow(snapshot, id)
              if (!known.has(id)) {
                known.add(id)
                if (!root) continue
                observeTeam(snapshot, id)
                targets.push(id)
                continue
              }
              if (!root) continue
              if (agentTeamOf(snapshot, id) !== undefined) {
                observeTeam(snapshot, id)
              } else if (observedOn.has(id) && !healing.has(id)) {
                // The projection was present and on, then vanished without an
                // explicit off. Ask the official service to pull the list once.
                healing.add(id)
                targets.push(id)
              }
            }
            if (targets.length > 0) requestRefresh(targets)
          }

          const stop = sessions.list.subscribe(scan)
          scan()
          return () => {
            stopped = true
            pendingIds.clear()
            stop()
          }
        }, 'permission-defaults: new-session list projection sync')
      })
    }

    return {
      name: PACKAGE_NAME,
      inject: ['slots', 'configForms', 'locale', 'remote', 'remote.permissionPresets'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(LOCALE_NS, { zh, en }),
          'permission-defaults: settings row dictionaries',
        )

        const catalogStore = createStore({ status: 'idle', value: null })
        let disposed = false
        let catalogGeneration = 0
        const refreshCatalog = async () => {
          if (disposed) return
          // Mount retries and catalog events may overlap. Only the latest
          // request may publish a result (including errors) to the store.
          const generation = ++catalogGeneration
          const isCurrent = () => !disposed && generation === catalogGeneration
          const held = catalogStore.getSnapshot()
          catalogStore.set({ status: 'loading', value: held.value })
          try {
            const response = await ctx.remote.permissionPresets.catalog()
            if (!isCurrent()) return
            catalogStore.set(response.ok
              ? { status: 'ready', value: response.value }
              : { status: 'error', value: null })
          } catch (_error) {
            if (isCurrent()) catalogStore.set({ status: 'error', value: null })
          }
        }

        ctx.effect(() => {
          void refreshCatalog()
          const stop = ctx.remote.$on(CATALOG_EVENT, () => { void refreshCatalog() })
          return () => {
            disposed = true
            stop()
          }
        }, 'permission-defaults: permission catalog')

        const ownForm = ctx.configForms.get(ENTRY_ID)
        const injected = () => ({
          ownForm,
          catalog: catalogStore,
          refreshCatalog,
        })

        // True while the grouped settings slot is declared. The legacy-slot
        // copies subscribe to this store and render nothing meanwhile.
        const groupedSettings = createStore(false)

        ctx.slots.inject(MODERN_SETTINGS_SLOT, () => {
          groupedSettings.set(true)
          const stopPermission = ctx.slots.register({
            name: MODERN_SETTINGS_SLOT,
            id: 'permission',
            order: 0,
            // Lowest priority renders for a reused id, so this shadows the
            // shipped row instead of colliding with it.
            priority: -1,
            locale: LOCALE_NS,
            inject: injected,
          }, PermissionRow)
          const stopTeam = ctx.slots.register({
            name: MODERN_SETTINGS_SLOT,
            id: 'agent-team-default',
            order: 1,
            locale: LOCALE_NS,
            inject: injected,
          }, TeamDefaultRow)
          const stopEffort = ctx.slots.register({
            name: MODERN_SETTINGS_SLOT,
            id: 'model-effort-default',
            order: 2,
            locale: LOCALE_NS,
            inject: injected,
          }, EffortDefaultRow)
          return () => {
            groupedSettings.set(false)
            stopEffort()
            stopTeam()
            stopPermission()
          }
        })

        const legacyInjected = () => ({ ...injected(), groupedSettings })
        const LegacyPermissionRow = hideWhenGrouped(PermissionRow)
        const LegacyTeamDefaultRow = hideWhenGrouped(TeamDefaultRow)
        const LegacyEffortDefaultRow = hideWhenGrouped(EffortDefaultRow)

        // Compatibility fallback for DSH 0.2.2-rc.5 (and any host where the
        // grouped slot is unavailable). Same ids and shadowing priority as the
        // modern registration; wrappers hide these rows on hosts that render
        // the grouped slot.
        ctx.slots.inject(LEGACY_SETTINGS_SLOT, () => {
          const stopPermission = ctx.slots.register({
            name: LEGACY_SETTINGS_SLOT,
            id: 'permission',
            order: 0,
            priority: -1,
            locale: LOCALE_NS,
            inject: legacyInjected,
          }, LegacyPermissionRow)
          const stopTeam = ctx.slots.register({
            name: LEGACY_SETTINGS_SLOT,
            id: 'agent-team-default',
            order: 1,
            priority: -1,
            locale: LOCALE_NS,
            inject: legacyInjected,
          }, LegacyTeamDefaultRow)
          const stopEffort = ctx.slots.register({
            name: LEGACY_SETTINGS_SLOT,
            id: 'model-effort-default',
            order: 2,
            priority: -1,
            locale: LOCALE_NS,
            inject: legacyInjected,
          }, LegacyEffortDefaultRow)
          return () => {
            stopEffort()
            stopTeam()
            stopPermission()
          }
        })

        installEffortDefaults(ctx, ownForm)
        installSessionListReconcile(ctx)
      },
    }
  },
})
