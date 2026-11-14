import { useT } from '../i18n';

interface DestinationRowProps {
  destination: string | null;
  /** Called after the user picked a new folder (or cancelled the dialog). */
  onChanged: () => void;
  label?: string;
}

/** Destination folder with Show in Finder and Change. */
export function DestinationRow(props: DestinationRowProps) {
  const t = useT();
  const change = (): void => {
    void window.phoneDoctor.chooseDestination().then(props.onChanged);
  };
  return (
    <div className="option-row">
      {props.label === undefined ? null : (
        <span className="field-label">{props.label}</span>
      )}
      <span className="clip option-path" title={props.destination ?? ''}>
        {props.destination ?? t('files.destinationNeedsPhone')}
      </span>
      <button
        type="button"
        className="button"
        disabled={props.destination === null}
        onClick={() => void window.phoneDoctor.revealDestination()}
      >
        {t('files.showInFinder')}
      </button>
      <button type="button" className="button" onClick={change}>
        {t('files.change')}
      </button>
    </div>
  );
}
