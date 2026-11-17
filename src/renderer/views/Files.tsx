import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  DEFAULT_ROOTS,
  isActiveStatus,
  type FileEntry,
  type FilesContext,
  type TransferMode,
} from '../../shared/files';
import { normalizeRoots } from '../../shared/roots';
import type { PortSnapshot } from '../../shared/types';
import { DestinationRow } from '../components/DestinationRow';
import { DiskUsageNote } from '../components/DiskUsageNote';
import { FileTree } from '../components/FileTree';
import { HelperError } from '../components/HelperError';
import { JobProgress } from '../components/JobProgress';
import { RequiresHint } from '../components/RequiresHint';
import { RescueToggle } from '../components/RescueToggle';
import { SourceTag } from '../components/SourceTag';
import { isTranslationKey, useT } from '../i18n';
import { useKnownFolders } from '../lib/known-folders';
import { useFilesContext } from '../lib/useFilesContext';
import { hasJob, useJob } from '../lib/useJob';

function mtpReady(snapshot: PortSnapshot | null): boolean {
  return snapshot?.state.kind === 'usb' && snapshot.state.device.mtpAvailable;
}

function phoneOnUsb(snapshot: PortSnapshot | null): boolean {
  return snapshot?.state.kind === 'usb';
}

function isInside(path: string, parent: string): boolean {
  return path.startsWith(`${parent}/`);
}

function useSelection(initial: readonly string[]) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(initial),
  );
  const covered = useCallback(
    (path: string) => [...selected].some((root) => isInside(path, root)),
    [selected],
  );
  const toggle = useCallback((path: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(path)) {
        next.delete(path);
        return next;
      }
      return new Set(normalizeRoots([...next, path]));
    });
  }, []);
  return { selected, covered, toggle };
}

function useThumb(picked: FileEntry | null): string | 'none' | null {
  const [thumb, setThumb] = useState<string | 'none' | null>(null);
  useEffect(() => {
    setThumb(null);
    if (picked === null) {
      return undefined;
    }
    let cancelled = false;
    void window.phoneDoctor.getThumb(picked.id).then((result) => {
      if (!cancelled) {
        setThumb(result.ok ? result.value : 'none');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [picked]);
  return thumb;
}

function Preview({ picked }: { picked: FileEntry | null }) {
  const t = useT();
  const thumb = useThumb(picked);
  return (
    <aside className="preview" aria-label={t('files.preview')}>
      <h3 className="section-title">{t('files.preview')}</h3>
      {picked === null ? <p className="muted">{t('files.pickImage')}</p> : null}
      {picked !== null && thumb === null ? (
        <p className="muted">{t('files.loading')}</p>
      ) : null}
      {picked !== null && thumb === 'none' ? (
        <p className="muted">{t('files.noThumb')}</p>
      ) : null}
      {picked !== null && thumb !== null && thumb !== 'none' ? (
        <img className="preview-image" src={thumb} alt={picked.name} />
      ) : null}
      {picked === null ? null : (
        <p className="clip" title={picked.name}>
          {picked.name}
        </p>
      )}
    </aside>
  );
}

interface OptionsProps {
  /** Shown under the destination: sizes on this Mac. */
  usage: ReactNode;
  /** Shown beside the copy or move choice. */
  rescue: ReactNode;
  info: FilesContext;
  destination: string | null;
  mode: TransferMode;
  onMode: (mode: TransferMode) => void;
  onDestinationChanged: () => void;
}

function Options(props: OptionsProps) {
  const t = useT();
  const { move } = props.info;
  const reason = move.reasonKey;
  return (
    <div className="options">
      <DestinationRow
        label={t('files.destination')}
        destination={props.destination}
        onChanged={props.onDestinationChanged}
      />
      {props.usage}
      <div className="option-sets">
        <fieldset className="mode-set">
          <legend>{t('files.mode')}</legend>
          <label className="radio">
            <input
              type="radio"
              name="mode"
              checked={props.mode === 'copy'}
              onChange={() => props.onMode('copy')}
            />
            {t('files.modeCopy')}
          </label>
          <label className="radio">
            <input
              type="radio"
              name="mode"
              checked={props.mode === 'move'}
              disabled={!move.allowed}
              onChange={() => props.onMode('move')}
            />
            {t('files.modeMove')}
          </label>
          {reason !== null && isTranslationKey(reason) ? (
            <p className="muted move-reason">{t(reason)}</p>
          ) : null}
        </fieldset>
        {props.rescue}
      </div>
    </div>
  );
}

/** A refresh that lost its tree (phone gone, copy started) must not stay busy. */
function isRefreshing(
  requested: boolean,
  ready: boolean,
  active: boolean,
): boolean {
  return requested && ready && !active;
}

interface ActionsProps {
  roots: string[];
  /** Selected folders the phone does not have; they are passed over. */
  missing: string[];
  active: boolean;
  ready: boolean;
  /** Start needs a phone on USB, which also names the default folder. */
  phone: boolean;
  onStart: () => void;
  refreshing: boolean;
  onRefresh: () => void;
}

function Actions(props: ActionsProps) {
  const t = useT();
  const present = props.roots.length - props.missing.length;
  return (
    <div className="actions">
      <button
        type="button"
        className="button button-primary"
        disabled={props.roots.length === 0 || props.active || !props.phone}
        onClick={props.onStart}
      >
        {t('files.start')}
      </button>
      <button
        type="button"
        className="button"
        disabled={!props.active}
        onClick={() => void window.phoneDoctor.cancelCopy()}
      >
        {t('files.cancel')}
      </button>
      <button
        type="button"
        className="button"
        disabled={props.active || !props.ready || props.refreshing}
        aria-busy={props.refreshing}
        onClick={props.onRefresh}
      >
        {t(props.refreshing ? 'files.refreshing' : 'files.refresh')}
      </button>
      <span className="muted">
        {props.roots.length === 0
          ? t('files.noRoots')
          : t('files.selected', { count: present })}
      </span>
      {props.missing.length === 0 ? null : (
        <span className="muted clip folders-missing">
          {t('files.notOnPhone', { names: props.missing.join(', ') })}
        </span>
      )}
    </div>
  );
}

function useTransfer(info: FilesContext | null) {
  const [picked, setPicked] = useState<TransferMode | null>(null);
  const changeMode = (next: TransferMode): void => setPicked(next);
  const mode = picked ?? info?.defaultAction ?? 'copy';
  return {
    mode: info?.move.allowed === true ? mode : 'copy',
    destination: info?.destination ?? null,
    changeMode,
  };
}

interface FilesProps {
  snapshot: PortSnapshot | null;
}

export function Files({ snapshot }: FilesProps) {
  const t = useT();
  const [info, reloadInfo] = useFilesContext(snapshot);
  const job = useJob();
  const { selected, covered, toggle } = useSelection(DEFAULT_ROOTS);
  const [picked, setPicked] = useState<FileEntry | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const onTreeLoaded = useCallback(() => setRefreshing(false), []);
  const transfer = useTransfer(info);
  const folders = useKnownFolders();
  const active = job !== null && isActiveStatus(job.status);
  const ready = mtpReady(snapshot);
  const roots = normalizeRoots([...selected]);
  const start = (): void => {
    void window.phoneDoctor.startCopy({
      roots,
      mode: transfer.mode,
    });
  };
  return (
    <section className="view">
      <h2 className="view-title">{t('tab.files')}</h2>
      <p className="muted">
        <SourceTag source="mtp" />
      </p>
      {ready || active ? null : (
        <p className="muted">
          {t('files.noMtp')} <RequiresHint need="mtp" />
        </p>
      )}
      {info === null ? null : (
        <Options
          info={info}
          destination={transfer.destination}
          mode={transfer.mode}
          onMode={transfer.changeMode}
          onDestinationChanged={reloadInfo}
          usage={<DiskUsageNote job={job} destination={transfer.destination} />}
          rescue={<RescueToggle running={active} />}
        />
      )}
      <Actions
        roots={roots}
        missing={folders.missingOf(roots)}
        active={active}
        ready={ready}
        phone={phoneOnUsb(snapshot)}
        onStart={start}
        refreshing={isRefreshing(refreshing, ready, active)}
        onRefresh={() => {
          setRefreshing(true);
          setReloadKey((key) => key + 1);
        }}
      />
      {hasJob(job) ? <JobProgress job={job} /> : null}
      <div className="browser">
        <div className="tree-pane">
          {active ? <HelperError kind="copying" detail={null} /> : null}
          {!active && ready ? (
            <FileTree
              selected={selected}
              covered={covered}
              onToggle={toggle}
              onPickFile={setPicked}
              pickedId={picked?.id ?? null}
              reloadKey={reloadKey}
              onReload={() => setReloadKey((key) => key + 1)}
              onLoaded={onTreeLoaded}
              onTopLevel={folders.report}
            />
          ) : null}
        </div>
        <Preview picked={picked} />
      </div>
    </section>
  );
}
