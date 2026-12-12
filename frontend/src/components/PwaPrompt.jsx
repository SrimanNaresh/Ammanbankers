import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useT } from '../i18n.jsx';
import { useBrand } from '../brand.js';

export default function PwaPrompt() {
  const { needRefresh: [needRefresh, setNeedRefresh], updateServiceWorker } = useRegisterSW();
  const [installEvt, setInstallEvt] = useState(null);
  const [offline, setOffline] = useState(!navigator.onLine);
  const t = useT();
  const brand = useBrand();

  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setInstallEvt(e); };
    const onInstalled = () => setInstallEvt(null);
    const net = () => setOffline(!navigator.onLine);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener('online', net);
    window.addEventListener('offline', net);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener('online', net);
      window.removeEventListener('offline', net);
    };
  }, []);

  return (
    <div className="toasts">
      {offline && <div className="toast warn">{t('You are offline. Data will refresh when you reconnect.')}</div>}
      {needRefresh && (
        <div className="toast">
          {t('A new version is available.')}
          <button className="btn sm" onClick={() => updateServiceWorker(true)}>{t('Update')}</button>
          <button className="btn sm ghost" onClick={() => setNeedRefresh(false)}>{t('Later')}</button>
        </div>
      )}
      {installEvt && (
        <div className="toast">
          {t('Install {name} on this device.', { name: brand.name })}
          <button className="btn sm" onClick={async () => { installEvt.prompt(); await installEvt.userChoice; setInstallEvt(null); }}>{t('Install')}</button>
          <button className="btn sm ghost" onClick={() => setInstallEvt(null)}>{t('Not now')}</button>
        </div>
      )}
    </div>
  );
}
