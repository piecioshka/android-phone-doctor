import { useEffect, useState } from 'react';
import { useT } from '../i18n';

function useRescue(): [boolean, (enabled: boolean) => void] {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    void window.phoneDoctor.getRescue().then(setEnabled);
  }, []);
  const change = (next: boolean): void => {
    void window.phoneDoctor.setRescue(next).then(setEnabled);
  };
  return [enabled, change];
}

interface RescueToggleProps {
  /** A running copy locks the switch. */
  running: boolean;
}

/** Rescue mode: copy only, and always off after the app starts. */
export function RescueToggle({ running }: RescueToggleProps) {
  const t = useT();
  const [enabled, setEnabled] = useRescue();
  return (
    <fieldset className="mode-set rescue">
      <legend>{t('rescue.title')}</legend>
      <label className="radio rescue-toggle">
        <input
          type="checkbox"
          checked={enabled}
          disabled={running}
          onChange={(event) => setEnabled(event.target.checked)}
        />
        {t('rescue.toggle')}
      </label>
      <p className="muted rescue-state">
        {enabled ? t('rescue.armed') : t('rescue.off')}
      </p>
      <p className="muted rescue-note">
        {t('rescue.copyOnly')}. {t('rescue.folders')}
      </p>
    </fieldset>
  );
}
