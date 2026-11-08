import { useT, type Translate } from '../i18n';
import { busyMessage } from '../lib/busy-message';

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

/** A problem with the phone or the helper. The tab around it stays usable. */
export function HelperError({ kind, detail }: HelperErrorProps) {
  const t = useT();
  return (
    <p className="problem" role="alert" data-kind={kind}>
      {messageFor(kind, detail, t)}
    </p>
  );
}
