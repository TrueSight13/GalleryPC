import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, Moon, Sun, Trash2, X } from "lucide-react";
import { useT } from "@/i18n";
import { formatBytes } from "@/lib/format";
import {
  type AppInfo,
  type DefaultAppStatus,
  clearThumbnailCache,
  getAppInfo,
  winGetDefaultAppStatus,
  winRegisterDefaultApp,
} from "@/lib/tauri";
import { useAppStore } from "@/stores/appStore";
import { useGalleryStore } from "@/stores/galleryStore";

export function SettingsModal() {
  const t = useT();
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const language = useAppStore((s) => s.language);
  const setLanguage = useAppStore((s) => s.setLanguage);
  const showToast = useGalleryStore((s) => s.showToast);

  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [defaultAppStatus, setDefaultAppStatus] =
    useState<DefaultAppStatus | null>(null);
  const [registeringDefault, setRegisteringDefault] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    if (!settingsOpen) return;
    let active = true;
    getAppInfo().then((info) => {
      if (active) setAppInfo(info);
    });
    winGetDefaultAppStatus()
      .then((status) => {
        if (active) setDefaultAppStatus(status);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [settingsOpen]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setSettingsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [settingsOpen, setSettingsOpen]);

  if (!settingsOpen) return null;

  const handleSetDefaultApp = async () => {
    setRegisteringDefault(true);
    try {
      await winRegisterDefaultApp();
      const updated = await winGetDefaultAppStatus();
      setDefaultAppStatus(updated);
      showToast(t.settings.defaultAppOpenedToast);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      setRegisteringDefault(false);
    }
  };

  const handleClearCache = async () => {
    setClearing(true);
    try {
      const res = await clearThumbnailCache();
      showToast(
        t.settings.cacheCleared
          .replace("{files}", String(res.filesRemoved))
          .replace("{size}", formatBytes(res.bytesFreed)),
      );
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      setClearing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-neutral-200 bg-white p-6 shadow-2xl dark:border-[#3D3D3D] dark:bg-[#2B2B2B]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            {t.settings.title}
          </h2>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="flex h-8 w-8 items-center justify-center rounded-xl text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Appearance & Language */}
        <div className="mt-5 space-y-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            {t.settings.appearance}
          </h3>

          <div className="flex items-center justify-between rounded-2xl bg-neutral-100/80 px-4 py-3 dark:bg-neutral-800/60">
            <span className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              {t.settings.themeLabel}
            </span>
            <div className="flex items-center gap-1 rounded-xl bg-white p-1 shadow-sm dark:bg-[#2B2B2B]">
              <button
                type="button"
                onClick={() => setTheme("dark")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  theme === "dark"
                    ? "bg-blue-600 text-white"
                    : "text-neutral-600 dark:text-neutral-400"
                }`}
              >
                <Moon className="h-3.5 w-3.5" />
                <span>{t.settings.themeDark}</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme("light")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  theme === "light"
                    ? "bg-blue-600 text-white"
                    : "text-neutral-600 dark:text-neutral-400"
                }`}
              >
                <Sun className="h-3.5 w-3.5" />
                <span>{t.settings.themeLight}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-2xl bg-neutral-100/80 px-4 py-3 dark:bg-neutral-800/60">
            <span className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              {t.settings.languageLabel}
            </span>
            <div className="flex items-center gap-1 rounded-xl bg-white p-1 shadow-sm dark:bg-[#2B2B2B]">
              <button
                type="button"
                onClick={() => setLanguage("vi")}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  language === "vi"
                    ? "bg-blue-600 text-white"
                    : "text-neutral-600 dark:text-neutral-400"
                }`}
              >
                {t.settings.languageVi}
              </button>
              <button
                type="button"
                onClick={() => setLanguage("en")}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  language === "en"
                    ? "bg-blue-600 text-white"
                    : "text-neutral-600 dark:text-neutral-400"
                }`}
              >
                {t.settings.languageEn}
              </button>
            </div>
          </div>
        </div>

        {/* Default App (Windows) */}
        {appInfo?.isTauri && (
          <div className="mt-6 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
              {t.settings.defaultAppTitle}
            </h3>
            <div className="space-y-3 rounded-2xl bg-neutral-100/80 p-4 dark:bg-neutral-800/60">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
                      {t.settings.defaultAppLabel}
                    </span>
                    {defaultAppStatus?.registered && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>{t.settings.defaultAppRegisteredBadge}</span>
                      </span>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                    {t.settings.defaultAppDesc}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={registeringDefault}
                  onClick={handleSetDefaultApp}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-medium text-white shadow-sm transition hover:bg-blue-500 disabled:opacity-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>
                    {registeringDefault
                      ? t.settings.defaultAppOpening
                      : t.settings.defaultAppBtn}
                  </span>
                </button>
              </div>
              {defaultAppStatus?.isDevBuild && (
                <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
                  {t.settings.defaultAppDevWarning}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Storage & Runtime */}
        <div className="mt-6 space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            {t.settings.storageTitle}
          </h3>
          <div className="space-y-2 rounded-2xl bg-neutral-100/80 p-4 text-xs dark:bg-neutral-800/60">
            <div className="flex justify-between gap-4">
              <span className="text-neutral-500 dark:text-neutral-400">
                {t.settings.appVersion}
              </span>
              <span className="font-mono text-neutral-800 dark:text-neutral-200">
                {t.appName} v{appInfo?.appVersion ?? "1.1.0"}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-neutral-500 dark:text-neutral-400">
                {t.settings.os}
              </span>
              <span className="font-mono text-neutral-800 dark:text-neutral-200">
                {appInfo?.os ?? "..."}
              </span>
            </div>
            <div className="space-y-0.5 pt-1">
              <div className="text-neutral-500 dark:text-neutral-400">
                {t.settings.dbPath}
              </div>
              <div className="select-text break-all font-mono text-[11px] text-neutral-700 dark:text-neutral-300">
                {appInfo?.dbPath ?? "..."}
              </div>
            </div>
            <div className="space-y-0.5 pt-1">
              <div className="text-neutral-500 dark:text-neutral-400">
                {t.settings.thumbCacheDir}
              </div>
              <div className="select-text break-all font-mono text-[11px] text-neutral-700 dark:text-neutral-300">
                {appInfo?.thumbCacheDir ?? "..."}
              </div>
            </div>
            {appInfo && !appInfo.isTauri && (
              <p className="pt-1 text-[11px] text-amber-600 dark:text-amber-400">
                {t.settings.browserFallbackNote}
              </p>
            )}
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between gap-3">
          {appInfo?.isTauri ? (
            <button
              type="button"
              disabled={clearing}
              onClick={handleClearCache}
              className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 px-3.5 py-2 text-xs font-medium text-neutral-700 transition hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              <Trash2 className="h-3.5 w-3.5 text-rose-500" />
              <span>{t.settings.clearCache}</span>
            </button>
          ) : (
            <div />
          )}

          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="rounded-xl bg-neutral-200 px-4 py-2 text-xs font-medium text-neutral-800 transition hover:bg-neutral-300 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
          >
            {t.settings.close}
          </button>
        </div>
      </div>
    </div>
  );
}
