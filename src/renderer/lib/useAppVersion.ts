import { useEffect, useState } from 'react';

/** The app version, or an empty string until the main process answers. */
export function useAppVersion(): string {
  const [version, setVersion] = useState('');
  useEffect(() => {
    void window.phoneDoctor.getAppVersion().then(setVersion);
  }, []);
  return version;
}
