import plugin from "@opencode/plugin";

// The Desktop GUI half of __TITLE__. It is a zero-build Psychoscript folder:
// the app loads this TSX directly and provides @opencode/plugin and @opencode/ui.
// Settings stay on the server (ctx.storage); the GUI talks to the server RPC
// through Server.RpcAsync and refreshes on the RPC `updated` event.
// plugin.toml declares the server-write capability for those RPC calls.

type PluginSettings = {
  enabled: boolean;
  label: string;
  debug: boolean;
};

type DebugInfo = {
  path: string;
  bytes: number;
};

const DEFAULTS: PluginSettings = {
  enabled: true,
  label: "__TITLE__",
  debug: false,
};

function normalizeSettings(value: unknown): PluginSettings {
  const record =
    value !== null && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  return {
    enabled:
      typeof record.enabled === "boolean"
        ? record.enabled
        : DEFAULTS.enabled,
    label: typeof record.label === "string" ? record.label : DEFAULTS.label,
    debug: typeof record.debug === "boolean" ? record.debug : DEFAULTS.debug,
  };
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server");
  const Toast = ctx.GetService("Toast");
  const Dialog = ctx.GetService("Dialog");
  const System = ctx.GetService("System");
  const Layout = ctx.GetService("Layout");

  const changed = ctx.CreateSignal();
  const editor = ctx.CreateEditor(DEFAULTS.label);

  let settings = { ...DEFAULTS };
  let version = "";
  let error: string | undefined;
  let debugInfo: DebugInfo | undefined;

  async function rpc(
    rpcId: string,
    method: string,
    input: Record<string, unknown> = {},
  ): Promise<any> {
    const res = await Server.RpcAsync(rpcId, method, input);
    if (!res.ok) throw new Error(res.error ?? `HTTP ${res.status}`);
    const json: any = res.json;
    if (json !== null && typeof json === "object") {
      if ("output" in json) return json.output;
      if (
        json.data !== null &&
        typeof json.data === "object" &&
        "output" in json.data
      ) {
        return json.data.output;
      }
    }
    return json;
  }

  const call = (method: string, input?: Record<string, unknown>) =>
    rpc("__ID__.settings", method, input);
  const callDebug = (method: string, input?: Record<string, unknown>) =>
    rpc("__ID__.debug", method, input);

  async function refreshDebug(): Promise<void> {
    try {
      const info = await callDebug("info");
      debugInfo =
        info !== null && typeof info === "object"
          ? {
              path: String(info.path ?? ""),
              bytes: Number(info.bytes ?? 0),
            }
          : undefined;
    } catch {
      // Keep the last known value; the main settings error reports outages.
    }
  }

  async function refresh(): Promise<void> {
    try {
      const [state, info] = await Promise.all([call("get"), call("version")]);
      settings = normalizeSettings(state?.settings);
      version = typeof info?.version === "string" ? info.version : "";
      error = undefined;
      if (editor.Text() !== settings.label) editor.SetText(settings.label);
      await refreshDebug();
    } catch (cause) {
      error = message(cause);
    }
    changed.Fire();
  }

  async function save(next: PluginSettings): Promise<void> {
    settings = next;
    changed.Fire();
    try {
      const out = await call("set", { settings: next });
      settings = normalizeSettings(out?.settings);
      error = undefined;
      if (editor.Text() !== settings.label) editor.SetText(settings.label);
    } catch (cause) {
      error = message(cause);
      Toast.Error("__TITLE__", "Could not save the shared settings.");
    }
    changed.Fire();
  }

  async function reset(): Promise<void> {
    const confirmed = await Dialog.ConfirmAsync({
      title: "Reset settings?",
      body: "Restore the built-in settings. Stored data is kept.",
      confirmLabel: "Reset",
      destructive: true,
    });
    if (!confirmed) return;
    try {
      const out = await call("reset");
      settings = normalizeSettings(out?.settings);
      error = undefined;
      if (editor.Text() !== settings.label) editor.SetText(settings.label);
      await refreshDebug();
      Toast.Success("__TITLE__", "Settings reset.");
    } catch (cause) {
      error = message(cause);
      Toast.Error("__TITLE__", "Could not reset the settings.");
    }
    changed.Fire();
  }

  async function clearDebug(): Promise<void> {
    try {
      await callDebug("clear");
      await refreshDebug();
      Toast.Success("__TITLE__", "Debug log cleared.");
    } catch (cause) {
      Toast.Error("__TITLE__", "Could not clear the debug log.");
      void cause;
    }
    changed.Fire();
  }

  function copyPath(): void {
    if (!debugInfo) return;
    System.CopyText(debugInfo.path);
    Toast.Info("__TITLE__", "Debug log path copied to the clipboard.");
  }

  function revealPath(): void {
    if (debugInfo) System.Reveal(debugInfo.path);
  }

  editor.Changed.Connect((text) => {
    if (text === settings.label) return;
    void save({ ...settings, label: text });
  });

  Server.OnEvent("rpc.__ID__.settings").Connect(() => {
    void refresh();
  });

  const memoVersion = () =>
    [
      changed.Version(),
      settings.enabled,
      settings.label,
      settings.debug,
      error ?? "",
      version,
      debugInfo?.path ?? "",
      debugInfo?.bytes ?? 0,
    ].join("|");

  ctx.AddSettingsPage({
    id: "__ID__",
    title: "__TITLE__ settings",
    description:
      "Settings are stored on the server and shared by the TUI and Desktop. Changes apply live.",
    icon: "settings",
    entries: [
      {
        id: "__ID__-enabled",
        title: "Enabled",
        description: "Turn the plugin on or off.",
      },
      {
        id: "__ID__-label",
        title: "Label",
        description: "Text shown by the plugin.",
      },
      {
        id: "__ID__-debug",
        title: "Debug logging",
        description: "Write diagnostic lines to the server debug log.",
      },
      {
        id: "__ID__-debug-path",
        title: "Log file",
        description: "The debug log path and size.",
      },
      {
        id: "__ID__-debug-clear",
        title: "Clear debug log",
        description: "Remove the current debug log file.",
      },
      {
        id: "__ID__-reset",
        title: "Reset settings",
        description: "Restore the built-in settings.",
      },
      {
        id: "__ID__-version",
        title: "Version",
        description: "The installed plugin version.",
      },
    ],
    render: (view) =>
      view.Memo("__ID__-settings", memoVersion(), () => (
        <col w="full" gap={12}>
          {error ? (
            <settingsList title="Connection">
              <settingsRow
                id="__ID__-connection"
                title="Server unavailable"
                description={error}
              >
                <button
                  text="Retry"
                  variant="ghost"
                  onPress={() => void refresh()}
                />
              </settingsRow>
            </settingsList>
          ) : null}

          <settingsList title="General">
            <settingsRow
              id="__ID__-enabled"
              title="Enabled"
              description="Turn the plugin on or off."
            >
              <switch
                checked={settings.enabled}
                onChange={(event) => {
                  if (typeof event.checked === "boolean") {
                    void save({ ...settings, enabled: event.checked });
                  }
                }}
              />
            </settingsRow>
            {settings.enabled ? (
              <settingsRow
                id="__ID__-label"
                title="Label"
                description="Text shown by the plugin."
              >
                <field
                  editor={editor}
                  placeholder="Label"
                  onSubmit={(event) => {
                    const text = event.text ?? editor.Text();
                    if (text !== settings.label) {
                      void save({ ...settings, label: text });
                    }
                  }}
                />
              </settingsRow>
            ) : null}
          </settingsList>

          {settings.enabled ? (
            <>
              <settingsList title="Debug">
                <settingsRow
                  id="__ID__-debug"
                  title="Debug logging"
                  description="Write [__ID__] diagnostic lines to the log file on the server. The log never includes prompts, command output, tokens or credentials."
                >
                  <switch
                    checked={settings.debug}
                    onChange={(event) => {
                      if (typeof event.checked === "boolean") {
                        void save({ ...settings, debug: event.checked });
                      }
                    }}
                  />
                </settingsRow>
                <settingsRow
                  id="__ID__-debug-path"
                  title="Log file"
                  description={
                    debugInfo
                      ? `${debugInfo.path} · ${formatBytes(debugInfo.bytes)}`
                      : "Loading…"
                  }
                >
                  <row gap={6}>
                    <button
                      text="Copy"
                      variant="ghost"
                      onPress={copyPath}
                    />
                    <button
                      text="Reveal"
                      variant="ghost"
                      onPress={revealPath}
                    />
                  </row>
                </settingsRow>
                <settingsRow
                  id="__ID__-debug-clear"
                  title="Clear debug log"
                  description="Remove the current debug log file. The next debug line creates it again."
                >
                  <button
                    text="Clear"
                    variant="danger"
                    onPress={() => void clearDebug()}
                  />
                </settingsRow>
              </settingsList>

              <settingsList title="Reset">
                <settingsRow
                  id="__ID__-reset"
                  title="Reset settings"
                  description="Restore the built-in settings. Stored data is kept."
                >
                  <button
                    text="Reset"
                    variant="danger"
                    onPress={() => void reset()}
                  />
                </settingsRow>
              </settingsList>
            </>
          ) : null}

          <settingsList title="About">
            <settingsRow
              id="__ID__-version"
              title="Version"
              description={`Installed __TITLE__ plugin version (contract ${ctx.contract}).`}
            >
              <text size={13}>{version ? `v${version}` : "Loading…"}</text>
            </settingsRow>
          </settingsList>
        </col>
      )),
  });

  ctx.AddCommand({
    id: "__ID__.settings",
    title: "__TITLE__ settings",
    description: "Edit the shared settings",
    group: "__TITLE__",
    run: () => Layout.OpenSettings("__ID__"),
  });

  void refresh();
});
