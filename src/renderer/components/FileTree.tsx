import { ChevronDown, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  BrowseFailure,
  BrowseResult,
  FileEntry,
  StorageInfo,
} from '../../shared/files';
import { isImageName } from '../../shared/images';
import { useT } from '../i18n';
import { spaceText } from '../lib/storage';
import { storageLabel } from '../lib/storage-label';
import { HelperError } from './HelperError';

/** MTP's parent id for the top level; 0 would ask for every object, recursively. */
const TOP_OF_STORAGE = 0xffffffff;

interface Problem {
  reason: BrowseFailure;
  detail: string | null;
}

/** Selection state shared by every folder in the tree. */
export interface TreeProps {
  selected: ReadonlySet<string>;
  covered: (path: string) => boolean;
  onToggle: (path: string) => void;
  onPickFile: (entry: FileEntry) => void;
  pickedId: number | null;
  /** Bumped to reload the tree from the phone. */
  reloadKey: number;
  /** Asks for a reload, after the phone was released. */
  onReload: () => void;
  /** Told the folder names at the top of each storage, once they are read. */
  onTopLevel: (storage: number, folders: string[]) => void;
}

type Loaded<T> = T | 'loading' | Problem;

function isProblem<T>(value: Loaded<T>): value is Problem {
  return typeof value === 'object' && value !== null && 'reason' in value;
}

function toLoaded<T>(result: BrowseResult<T>): T | Problem {
  return result.ok
    ? result.value
    : { reason: result.reason, detail: result.detail };
}

function joinPath(parent: string, name: string): string {
  return parent === '' ? name : `${parent}/${name}`;
}

function useChildren(
  storage: number,
  parent: number,
  reloadKey: number,
): Loaded<FileEntry[]> {
  const [children, setChildren] = useState<Loaded<FileEntry[]>>('loading');
  useEffect(() => {
    let cancelled = false;
    void window.phoneDoctor.listChildren(storage, parent).then((result) => {
      if (!cancelled) {
        setChildren(toLoaded(result));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [storage, parent, reloadKey]);
  return children;
}

interface LevelProps extends TreeProps {
  storage: number;
  parentId: number;
  parentPath: string;
}

function FileRow(props: TreeProps & { entry: FileEntry }) {
  const { entry } = props;
  const className =
    props.pickedId === entry.id ? 'tree-file tree-picked' : 'tree-file';
  return (
    <li>
      <button
        type="button"
        className={className}
        title={entry.name}
        disabled={!isImageName(entry.name)}
        onClick={() => props.onPickFile(entry)}
      >
        <span className="clip">{entry.name}</span>
      </button>
    </li>
  );
}

function Folder(props: LevelProps & { entry: FileEntry }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const path = joinPath(props.parentPath, props.entry.name);
  const inherited = props.covered(path);
  return (
    <li>
      <div className="tree-row">
        <button
          type="button"
          className="tree-toggle"
          aria-expanded={open}
          aria-label={props.entry.name}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        <input
          type="checkbox"
          aria-label={`${t('files.select')}: ${props.entry.name}`}
          title={inherited ? t('files.coveredByParent') : t('files.select')}
          checked={props.selected.has(path) || inherited}
          disabled={inherited}
          onChange={() => props.onToggle(path)}
        />
        <span className="clip" title={props.entry.name}>
          {props.entry.name}
        </span>
      </div>
      {open ? (
        <ul className="tree-list">
          <Level {...props} parentId={props.entry.id} parentPath={path} />
        </ul>
      ) : null}
    </li>
  );
}

/** Passes the top of a storage up, so the view knows which folders exist. */
function useTopLevelReport(props: LevelProps, children: Loaded<FileEntry[]>) {
  const { storage, parentPath, onTopLevel } = props;
  useEffect(() => {
    if (parentPath === '' && Array.isArray(children)) {
      onTopLevel(
        storage,
        children.filter((entry) => entry.folder).map((entry) => entry.name),
      );
    }
  }, [storage, parentPath, onTopLevel, children]);
}

function Level(props: LevelProps) {
  const t = useT();
  const children = useChildren(props.storage, props.parentId, props.reloadKey);
  useTopLevelReport(props, children);
  if (children === 'loading') {
    return <li className="tree-note muted">{t('files.loading')}</li>;
  }
  if (isProblem(children)) {
    return (
      <li className="tree-note">
        <HelperError
          kind={children.reason}
          detail={children.detail}
          onReleased={props.onReload}
        />
      </li>
    );
  }
  if (children.length === 0) {
    return <li className="tree-note muted">{t('files.emptyFolder')}</li>;
  }
  return (
    <>
      {children.map((entry) =>
        entry.folder ? (
          <Folder key={entry.id} {...props} entry={entry} />
        ) : (
          <FileRow key={entry.id} {...props} entry={entry} />
        ),
      )}
    </>
  );
}

function useStorages(
  reloadKey: number,
  onLoaded: () => void,
): Loaded<StorageInfo[]> {
  const [storages, setStorages] = useState<Loaded<StorageInfo[]>>('loading');
  useEffect(() => {
    let cancelled = false;
    setStorages('loading');
    void window.phoneDoctor.getStorage().then((result) => {
      if (!cancelled) {
        setStorages(toLoaded(result));
        onLoaded();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [reloadKey, onLoaded]);
  return storages;
}

/** Lazy tree of the phone's storages. Names come from the phone: text only. */
export function FileTree(props: TreeProps & { onLoaded: () => void }) {
  const t = useT();
  const storages = useStorages(props.reloadKey, props.onLoaded);
  if (storages === 'loading') {
    return <p className="muted">{t('files.loading')}</p>;
  }
  if (isProblem(storages)) {
    return (
      <HelperError
        kind={storages.reason}
        detail={storages.detail}
        onReleased={props.onReload}
      />
    );
  }
  return (
    <ul className="tree-list tree-root" aria-label={t('files.tree')}>
      {storages.map((storage) => (
        <li key={storage.id}>
          <div className="tree-row tree-storage">
            <span className="clip" title={storageLabel(storage.description, t)}>
              {storageLabel(storage.description, t)}
            </span>
            <span className="clip muted tree-space">
              {spaceText([storage], t)}
            </span>
          </div>
          <ul className="tree-list">
            <Level
              {...props}
              storage={storage.id}
              parentId={TOP_OF_STORAGE}
              parentPath=""
            />
          </ul>
        </li>
      ))}
    </ul>
  );
}
