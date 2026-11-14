import { useState } from 'react';
import { useT, type Translate } from '../i18n';
import { busyMessage, holdsSystemService } from '../lib/busy-message';

export type ProblemKind =
  | 'busy'
  | 'needs-unlock'
  | 'no-device'
  | 'copying'
  | 'destination'
  | 'not-responding'
  | 'error';

interface HelperErrorProps {
  kind: ProblemKind;
  /** Process names for `busy`, a reason for the others. Shown as text only. */
  detail: string | null;
  /** Called after the phone was released, to ask the phone again. */
  onReleased?: () => void;
}

function messageFor(
  kind: ProblemKind,
  detail: string | null,
  t: Translate,
): string {
  if (kind === 'busy') {
    return busyMessage(detail, t);
  }
  if (kind === 'not-responding') {
    return t('error.notResponding');
  }
  if (kind === 'needs-unlock') {
    return t('error.needsUnlock');
  }
  if (kind === 'no-device') {
    return t('error.noDevice');
  }
  if (kind === 'copying') {
    return t('error.copying');
  }
  if (kind === 'destination') {
    return t('error.destination', { detail: detail ?? '' });
  }
  return detail === null
    ? t('error.genericNoDetail')
    : t('error.generic', { detail });
}

type ReleaseState = 'idle' | 'releasing' | 'failed';

function ReleaseButton({ onReleased }: { onReleased?: () => void }) {
  const t = useT();
  const [state, setState] = useState<ReleaseState>('idle');
  const release = async (): Promise<void> => {
    setState('releasing');
    const released = await window.phoneDoctor.releasePhone();
    setState(released ? 'idle' : 'failed');
    if (released) {
      onReleased?.();
    }
  };
  const releasing = state === 'releasing';
  return (
    <>
      <button
        type="button"
        className="button problem-action"
        disabled={releasing}
        aria-busy={releasing}
        onClick={() => void release()}
      >
        {t(releasing ? 'error.releasing' : 'error.release')}
      </button>
      {state === 'failed' ? (
        <span className="problem-note">{t('error.releaseFailed')}</span>
      ) : null}
    </>
  );
}

/** A problem with the phone or the helper. The tab around it stays usable. */
export function HelperError({ kind, detail, onReleased }: HelperErrorProps) {
  const t = useT();
  const releasable = kind === 'busy' && holdsSystemService(detail);
  return (
    <div className="problem" role="alert" data-kind={kind}>
      <p className="problem-text">{messageFor(kind, detail, t)}</p>
      {releasable ? <ReleaseButton onReleased={onReleased} /> : null}
    </div>
  );
}
