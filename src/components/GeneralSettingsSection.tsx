import { useState, useEffect, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import { useI18n } from '@/hooks/useI18n';
import { getSyncedValue, setStoredValue, subscribeSyncStorageChange } from '@/lib/storage';

const GOOGLE_SEARCH_TOOLBAR_KEY = 'googleSearchToolbarEnabled';

interface GeneralSettingsSectionProps {
  onSettingsChanged?: () => void;
}

export default function GeneralSettingsSection({ onSettingsChanged }: GeneralSettingsSectionProps) {
  const { t, locale, setLocale, supportedLocales } = useI18n();

  const readOpenSearchInNewTabNewTab = () => {
    try {
      const scoped = localStorage.getItem('openSearchInNewTabNewTab');
      if (scoped !== null) return scoped === 'true';
      const legacy = localStorage.getItem('openSearchInNewTab') === 'true';
      localStorage.setItem('openSearchInNewTabNewTab', String(legacy));
      return legacy;
    } catch {
      return false;
    }
  };

  const readGoogleSearchToolbarEnabledLocal = () => {
    try {
      const raw = localStorage.getItem(GOOGLE_SEARCH_TOOLBAR_KEY);
      if (raw === null) return true;
      return raw !== 'false';
    } catch {
      return true;
    }
  };

  const [openSearchInNewTabNewTab, setOpenSearchInNewTabNewTab] = useState(readOpenSearchInNewTabNewTab);
  const [googleSearchToolbarEnabled, setGoogleSearchToolbarEnabled] = useState(readGoogleSearchToolbarEnabledLocal);
  const googleToolbarVersionRef = useRef(0);

  // 初始水合 + 监听设置与 sync 存储变化
  useEffect(() => {
    let active = true;

    const hydrateGoogleToolbar = async () => {
      const requestVersion = googleToolbarVersionRef.current;
      const synced = await getSyncedValue<boolean>(GOOGLE_SEARCH_TOOLBAR_KEY, true);
      if (active && googleToolbarVersionRef.current === requestVersion) {
        setGoogleSearchToolbarEnabled(synced !== false);
      }
    };
    void hydrateGoogleToolbar();

    const handler = () => {
      try {
        googleToolbarVersionRef.current += 1;
        setOpenSearchInNewTabNewTab(readOpenSearchInNewTabNewTab());
        setGoogleSearchToolbarEnabled(readGoogleSearchToolbarEnabledLocal());
      } catch {
        // ignore
      }
    };
    window.addEventListener('settings:updated', handler);

    const unsubscribeSync = subscribeSyncStorageChange(GOOGLE_SEARCH_TOOLBAR_KEY, ({ exists, value }) => {
      if (!active) return;
      googleToolbarVersionRef.current += 1;
      setGoogleSearchToolbarEnabled(exists ? value !== false : true);
    });

    return () => {
      active = false;
      window.removeEventListener('settings:updated', handler);
      unsubscribeSync();
    };
  }, []);

  const handleOpenInNewTabChange = (checked: boolean) => {
    setOpenSearchInNewTabNewTab(checked);
    try {
      localStorage.setItem('openSearchInNewTabNewTab', String(checked));
      localStorage.setItem('openSearchInNewTab', String(checked));
      window.dispatchEvent(new CustomEvent('settings:updated'));
    } catch {
      // ignore
    }
    onSettingsChanged?.();
  };

  const handleGoogleSearchToolbarChange = async (checked: boolean) => {
    googleToolbarVersionRef.current += 1;
    setGoogleSearchToolbarEnabled(checked);
    await setStoredValue(GOOGLE_SEARCH_TOOLBAR_KEY, checked);
    try {
      window.dispatchEvent(new CustomEvent('settings:updated'));
    } catch {
      // ignore
    }
    onSettingsChanged?.();
  };

  return (
    <div className="p-6 space-y-6">
      {/* 语言设置 */}
      <div className="p-4 rounded-lg border border-foreground/10">
        <h3 className="text-sm font-medium text-foreground mb-3">{t('language.title')}</h3>
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-foreground">{t('language.current')}</p>
          </div>
          <div className="relative">
            <select
              value={locale}
              onChange={(e) => setLocale(e.target.value as 'zh-CN' | 'en')}
              className="h-9 appearance-none rounded-md border border-foreground/15 bg-black/[0.03] dark:bg-white/[0.06] pl-3 pr-8 text-foreground text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {supportedLocales.map((loc) => (
                <option key={loc.value} value={loc.value}>{loc.label}</option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          </div>
        </div>
      </div>

      {/* 搜索行为设置 */}
      <div className="p-4 rounded-lg border border-foreground/10">
        <h3 className="text-sm font-medium text-foreground mb-3">{t('generalSettings.searchBehavior')}</h3>
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="open-in-new-tab-toggle" className="cursor-pointer space-y-0.5">
              <p className="text-sm font-medium text-foreground">{t('generalSettings.openInNewTabNewTab')}</p>
              <p className="text-xs text-muted-foreground">{t('generalSettings.openInNewTabNewTabDesc')}</p>
            </label>
            <label className="relative inline-flex items-center cursor-pointer flex-shrink-0">
              <input
                id="open-in-new-tab-toggle"
                type="checkbox"
                checked={openSearchInNewTabNewTab}
                onChange={(e) => handleOpenInNewTabChange(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-black/[0.12] dark:bg-white/[0.18] peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-ring rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-black/10 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-stone-600 peer-checked:bg-foreground/70"></div>
            </label>
          </div>

          <div className="border-t border-foreground/10 pt-4 flex items-center justify-between gap-4">
            <label htmlFor="google-search-toolbar-toggle" className="cursor-pointer space-y-0.5">
              <p className="text-sm font-medium text-foreground">{t('generalSettings.googleSearchToolbar')}</p>
              <p className="text-xs text-muted-foreground">{t('generalSettings.googleSearchToolbarDesc')}</p>
            </label>
            <label className="relative inline-flex items-center cursor-pointer flex-shrink-0">
              <input
                id="google-search-toolbar-toggle"
                type="checkbox"
                checked={googleSearchToolbarEnabled}
                onChange={(e) => {
                  void handleGoogleSearchToolbarChange(e.target.checked);
                }}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-black/[0.12] dark:bg-white/[0.18] peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-ring rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-black/10 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-stone-600 peer-checked:bg-foreground/70"></div>
            </label>
          </div>
        </div>
      </div>

      {/* 版本号 */}
      <div className="text-center text-xs text-muted-foreground pt-4">
        v{__APP_VERSION__}
      </div>
    </div>
  );
}
