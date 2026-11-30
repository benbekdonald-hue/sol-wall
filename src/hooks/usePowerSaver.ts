import { useEffect, useState } from 'react';
import type { PowerSaverMode } from '../types/wallet.ts';

interface NetworkInformationLike extends EventTarget {
  effectiveType?: 'slow-2g' | '2g' | '3g' | '4g';
  saveData?: boolean;
  downlink?: number;
}

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

interface NavigatorWithExtras extends Navigator {
  connection?: NetworkInformationLike;
  mozConnection?: NetworkInformationLike;
  webkitConnection?: NetworkInformationLike;
  getBattery?: () => Promise<BatteryManagerLike>;
}

export interface PowerSaverStatus {
  isPowerSaverActive: boolean;
  isSlowConnection: boolean;
  isLowBattery: boolean;
  online: boolean;
  batteryLevel: number | null;
  isCharging: boolean | null;
  effectiveType: string | null;
  reasonLabel: string | null;
}

export function usePowerSaver(mode: PowerSaverMode): PowerSaverStatus {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [effectiveType, setEffectiveType] = useState<string | null>(null);
  const [saveData, setSaveData] = useState<boolean>(false);
  const [downlink, setDownlink] = useState<number | null>(null);
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [isCharging, setIsCharging] = useState<boolean | null>(null);

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const nav = navigator as NavigatorWithExtras;
    const conn = nav.connection || nav.mozConnection || nav.webkitConnection;

    const readNetwork = () => {
      if (!conn) return;
      setEffectiveType(conn.effectiveType ?? null);
      setSaveData(Boolean(conn.saveData));
      setDownlink(typeof conn.downlink === 'number' ? conn.downlink : null);
    };

    if (conn) {
      readNetwork();
      conn.addEventListener?.('change', readNetwork);
    }

    let batteryObj: BatteryManagerLike | null = null;
    const readBattery = () => {
      if (!batteryObj) return;
      setBatteryLevel(batteryObj.level);
      setIsCharging(batteryObj.charging);
    };

    if (typeof nav.getBattery === 'function') {
      nav
        .getBattery()
        .then((bat) => {
          batteryObj = bat;
          readBattery();
          bat.addEventListener?.('levelchange', readBattery);
          bat.addEventListener?.('chargingchange', readBattery);
        })
        .catch(() => {
          // Battery API unsupported or restricted
        });
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (conn) {
        conn.removeEventListener?.('change', readNetwork);
      }
      if (batteryObj) {
        batteryObj.removeEventListener?.('levelchange', readBattery);
        batteryObj.removeEventListener?.('chargingchange', readBattery);
      }
    };
  }, []);

  const isSlowConnection =
    !online ||
    saveData ||
    effectiveType === 'slow-2g' ||
    effectiveType === '2g' ||
    effectiveType === '3g' ||
    (downlink !== null && downlink < 1.5);

  const isLowBattery =
    batteryLevel !== null && batteryLevel <= 0.2 && isCharging === false;

  const isPowerSaverActive =
    mode === 'ON' || (mode === 'AUTO' && (isSlowConnection || isLowBattery));

  let reasonLabel: string | null = null;
  if (mode === 'ON') {
    reasonLabel = 'Diaktifkan manual';
  } else if (mode === 'AUTO') {
    if (!online) {
      reasonLabel = 'Perangkat sedang offline';
    } else if (isSlowConnection && isLowBattery) {
      reasonLabel = 'Koneksi internet lambat & baterai rendah';
    } else if (isSlowConnection) {
      reasonLabel = saveData
        ? 'Penghemat data browser aktif'
        : `Koneksi internet lambat (${effectiveType ?? 'rendah'})`;
    } else if (isLowBattery) {
      reasonLabel = `Baterai rendah (${Math.round((batteryLevel ?? 0) * 100)}%)`;
    }
  }

  return {
    isPowerSaverActive,
    isSlowConnection,
    isLowBattery,
    online,
    batteryLevel,
    isCharging,
    effectiveType,
    reasonLabel,
  };
}
