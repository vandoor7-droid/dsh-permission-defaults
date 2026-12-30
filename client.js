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
          return () => {
            groupedSettings.set(false)
            stopTeam()
            stopPermission()
          }
        })

        const legacyInjected = () => ({ ...injected(), groupedSettings })
        const LegacyPermissionRow = hideWhenGrouped(PermissionRow)
        const LegacyTeamDefaultRow = hideWhenGrouped(TeamDefaultRow)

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
          return () => {
            stopTeam()
            stopPermission()
          }
        })

        installSessionListReconcile(ctx)
      },
    }
  },
})
