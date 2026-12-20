import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";

export interface AppInfo {
  appVersion: string;
  dbPath: string;
  thumbCacheDir: string;
  os: string;
  isTauri: boolean;
}

export interface ClearCacheResult {
  filesRemoved: number;
  bytesFreed: number;
}

export interface WatchedFolder {
  id: string;
  path: string;
  name: string;
  addedAt: number;
  lastScannedAt: number | null;
  itemCount: number;
  hasChildren: boolean;
}

export interface SubfolderNode {
  path: string;
  name: string;
  itemCount: number;
  favoriteCount: number;
  totalSize: number;
  createdAt: number;
  modifiedAt: number;
  latestTakenAt: number | null;
  coverPath: string | null;
  coverModifiedAt: number | null;
  coverSize: number | null;
  hasChildren: boolean;
  isFavorite: boolean;
}

export interface MediaItem {
  id: string;
  rootFolderId: string;
  path: string;
  parentDir: string;
  name: string;
  ext: string;
  mediaType: "image" | "video" | string;
  size: number;
  createdAt: number;
  modifiedAt: number;
  takenAt: number | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  isFavorite: boolean;
}

export interface MediaQuery {
  view: "all" | "this_pc" | "videos" | "favorites" | "folder";
  folderPath: string | null;
  recursive: boolean;
  search: string;
  datePresets: string[];
  dateAxis: "taken" | "modified" | "created";
  mediaTypes: string[];
  extensions: string[];
  sizeBuckets: string[];
  favoritesOnly: boolean;
  sortField: string;
  sortDir: "asc" | "desc";
}

export interface ArchiveItem {
  path: string;
  name: string;
  ext: string;
  size: number;
  createdAt: number;
  modifiedAt: number;
  isFavorite: boolean;
}

export interface MediaQueryResult {
  items: MediaItem[];
  subfolders: SubfolderNode[];
  archives: ArchiveItem[];
  availableExtensions: string[];
  totalCount: number;
}

export interface ScanSummary {
  folderId: string;
  totalFiles: number;
  upserted: number;
  removed: number;
}

export interface ScanProgress {
  active: boolean;
  processed: number;
  total: number;
}

export interface PasteResult {
  pastedPaths: string[];
  isCut: boolean;
}

const FALLBACK_APP_INFO: AppInfo = {
  appVersion: "—",
  dbPath: "N/A (browser preview)",
  thumbCacheDir: "N/A (browser preview)",
  os: "windows",
  isTauri: false,
};

export function isTauriEnv(): boolean {
  return isTauri();
}

export function getThumbUrl(path: string, mtime?: number, size?: number): string {
  if (!isTauriEnv()) return "";
  const url = convertFileSrc(path, "thumb");
  const params: string[] = [];
  if (mtime !== undefined) params.push(`m=${mtime}`);
  if (size !== undefined) params.push(`s=${size}`);
  return params.length > 0 ? `${url}?${params.join("&")}` : url;
}

export function getMediaUrl(path: string): string {
  if (!isTauriEnv()) return "";
  return convertFileSrc(path);
}

export async function getAppInfo(): Promise<AppInfo> {
  if (!isTauriEnv()) return FALLBACK_APP_INFO;
  try {
    const info = await invoke<Omit<AppInfo, "isTauri">>("get_app_info");
    return { ...info, isTauri: true };
  } catch {
    return FALLBACK_APP_INFO;
  }
}

export async function clearThumbnailCache(): Promise<ClearCacheResult> {
  return invoke<ClearCacheResult>("clear_thumbnail_cache");
}

export async function listWatchedFolders(): Promise<WatchedFolder[]> {
  if (!isTauriEnv()) return [];
  return invoke<WatchedFolder[]>("list_watched_folders");
}

export async function addWatchedFolders(paths: string[]): Promise<WatchedFolder[]> {
  return invoke<WatchedFolder[]>("add_watched_folders", { paths });
}

export async function removeWatchedFolder(id: string): Promise<WatchedFolder[]> {
  return invoke<WatchedFolder[]>("remove_watched_folder", { id });
}

export async function reorderWatchedFolders(
  orderedPaths: string[],
): Promise<WatchedFolder[]> {
  if (!isTauriEnv()) return [];
  return invoke<WatchedFolder[]>("reorder_watched_folders", { orderedPaths });
}

export async function rescanFolders(): Promise<ScanSummary[]> {
  return invoke<ScanSummary[]>("rescan_folders");
}

export async function listFolderChildren(folderPath: string): Promise<SubfolderNode[]> {
  if (!isTauriEnv()) return [];
  return invoke<SubfolderNode[]>("list_folder_children", { folderPath });
}

export async function queryMedia(query: MediaQuery): Promise<MediaQueryResult> {
  if (!isTauriEnv()) {
    return { items: [], subfolders: [], archives: [], availableExtensions: [], totalCount: 0 };
  }
  return invoke<MediaQueryResult>("query_media", { query });
}

export async function toggleFavorite(paths: string[], isFavorite: boolean): Promise<void> {
  return invoke<void>("toggle_favorite", { paths, isFavorite });
}

export async function clipboardCopy(paths: string[]): Promise<void> {
  return invoke<void>("clipboard_copy", { paths });
}

export async function clipboardCut(paths: string[]): Promise<void> {
  return invoke<void>("clipboard_cut", { paths });
}

export async function clipboardHasFiles(): Promise<boolean> {
  if (!isTauriEnv()) return false;
  return invoke<boolean>("clipboard_has_files");
}

export interface ConflictEntry {
  sourcePath: string;
  sourceName: string;
  sourceSize: number;
  sourceModifiedAt: number;
  sourceIsDir: boolean;
  destPath: string;
  destSize: number;
  destModifiedAt: number;
  destIsDir: boolean;
}

export type ConflictResolutionChoice = "replace" | "skip" | "keep_both";

export async function clipboardCheckPasteConflicts(
  targetDir: string,
): Promise<ConflictEntry[]> {
  if (!isTauriEnv()) return [];
  return invoke<ConflictEntry[]>("clipboard_check_paste_conflicts", { targetDir });
}

export async function clipboardPaste(
  targetDir: string,
  resolutions?: Record<string, ConflictResolutionChoice>,
): Promise<PasteResult> {
  return invoke<PasteResult>("clipboard_paste", {
    targetDir,
    resolutions: resolutions ?? null,
  });
}

export async function fileCreateFolder(parentDir: string, name: string): Promise<string> {
  return invoke<string>("file_create_folder", { parentDir, name });
}

export async function fileRename(oldPath: string, newName: string): Promise<string> {
  return invoke<string>("file_rename", { oldPath, newName });
}

export async function fileRenameBatch(
  paths: string[],
  baseName: string,
): Promise<[string, string][]> {
  return invoke<[string, string][]>("file_rename_batch", { paths, baseName });
}

export type UndoActionKind =
  | "delete"
  | "rename"
  | "move"
  | "copy"
  | "create_folder";

export interface UndoState {
  canUndo: boolean;
  undoKind: UndoActionKind | null;
  canRedo: boolean;
  redoKind: UndoActionKind | null;
}

export interface UndoRedoOutcome {
  actionKind: UndoActionKind;
  count: number;
  renamedPairs: [string, string][];
  affectedPaths: string[];
  state: UndoState;
}

const EMPTY_UNDO_STATE: UndoState = {
  canUndo: false,
  undoKind: null,
  canRedo: false,
  redoKind: null,
};

export async function getUndoState(): Promise<UndoState> {
  if (!isTauriEnv()) return EMPTY_UNDO_STATE;
  return invoke<UndoState>("get_undo_state");
}

export async function undoLastAction(): Promise<UndoRedoOutcome | null> {
  if (!isTauriEnv()) return null;
  return invoke<UndoRedoOutcome | null>("undo_last_action");
}

export async function redoLastAction(): Promise<UndoRedoOutcome | null> {
  if (!isTauriEnv()) return null;
  return invoke<UndoRedoOutcome | null>("redo_last_action");
}

export async function fileDelete(paths: string[], permanent: boolean): Promise<number> {
  return invoke<number>("file_delete", { paths, permanent });
}

export async function fileCheckConflicts(
  sourcePaths: string[],
  targetDir: string,
  isMove: boolean,
): Promise<ConflictEntry[]> {
  if (!isTauriEnv() || sourcePaths.length === 0) return [];
  return invoke<ConflictEntry[]>("file_check_conflicts", {
    sourcePaths,
    targetDir,
    isMove,
  });
}

export async function fileMoveOrCopy(
  sourcePaths: string[],
  targetDir: string,
  isMove: boolean,
  resolutions?: Record<string, ConflictResolutionChoice>,
): Promise<string[]> {
  return invoke<string[]>("file_move_or_copy", {
    sourcePaths,
    targetDir,
    isMove,
    resolutions: resolutions ?? null,
  });
}

export async function winRevealInExplorer(path: string): Promise<void> {
  return invoke<void>("win_reveal_in_explorer", { path });
}

export async function winOpenProperties(path: string): Promise<void> {
  return invoke<void>("win_open_properties", { path });
}

export async function winOpenDefaultApp(path: string): Promise<void> {
  return invoke<void>("win_open_default_app", { path });
}

export async function winSetWallpaper(path: string): Promise<void> {
  return invoke<void>("win_set_wallpaper", { path });
}

export async function winPrintFile(path: string): Promise<void> {
  return invoke<void>("win_print_file", { path });
}

export async function winStartFileDrag(
  paths: string[],
): Promise<"move" | "copy" | "none"> {
  if (!isTauriEnv() || paths.length === 0) return "none";
  return invoke<"move" | "copy" | "none">("win_start_file_drag", { paths });
}

export interface LaunchTarget {
  kind: "file" | "folder";
  path: string;
}

export async function takeLaunchTarget(): Promise<LaunchTarget | null> {
  if (!isTauriEnv()) return null;
  return invoke<LaunchTarget | null>("take_launch_target");
}

export async function queryTempFolder(
  query: MediaQuery,
): Promise<MediaQueryResult> {
  if (!isTauriEnv()) {
    return {
      items: [],
      subfolders: [],
      archives: [],
      availableExtensions: [],
      totalCount: 0,
    };
  }
  return invoke<MediaQueryResult>("query_temp_folder", { query });
}

export async function filterExistingDirs(paths: string[]): Promise<string[]> {
  if (!isTauriEnv() || paths.length === 0) return [];
  return invoke<string[]>("filter_existing_dirs", { paths });
}

export async function getViewerFiles(): Promise<string[]> {
  if (!isTauriEnv()) return [];
  return invoke<string[]>("get_viewer_files");
}

export async function listSiblingMedia(filePath: string): Promise<MediaItem[]> {
  if (!isTauriEnv()) return [];
  return invoke<MediaItem[]>("list_sibling_media", { filePath });
}

export async function listSpecificMedia(filePaths: string[]): Promise<MediaItem[]> {
  if (!isTauriEnv()) return [];
  return invoke<MediaItem[]>("list_specific_media", { filePaths });
}

export async function exitApp(): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("exit_app");
}

export interface DefaultAppStatus {
  registered: boolean;
  isDevBuild: boolean;
  exePath: string;
}

export async function winGetDefaultAppStatus(): Promise<DefaultAppStatus> {
  if (!isTauriEnv()) {
    return { registered: false, isDevBuild: true, exePath: "" };
  }
  return invoke<DefaultAppStatus>("win_get_default_app_status");
}

export async function winRegisterDefaultApp(): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("win_register_default_app");
}

export type ExtractResult =
  | { status: "done"; destinations: string[] }
  | {
      status: "conflict";
      stageDir: string;
      targetDir: string;
      remainingArchives: string[];
      conflicts: ConflictEntry[];
    };

export async function fileExtractArchives(
  paths: string[],
  intoSubfolder: boolean,
  password?: string | null,
): Promise<ExtractResult> {
  if (!isTauriEnv() || paths.length === 0) {
    return { status: "done", destinations: [] };
  }
  return invoke<ExtractResult>("file_extract_archives", {
    paths,
    intoSubfolder,
    password: password ?? null,
  });
}

export async function fileCommitExtractStage(
  stageDir: string,
  targetDir: string,
  resolutions?: Record<string, ConflictResolutionChoice>,
): Promise<number> {
  return invoke<number>("file_commit_extract_stage", {
    stageDir,
    targetDir,
    resolutions: resolutions ?? null,
  });
}

export type WebSaveResult =
  | { status: "saved"; path: string }
  | { status: "conflict"; conflict: ConflictEntry };

export async function fileSaveBytesToFolder(
  targetDir: string,
  fileName: string,
  bytes: number[],
): Promise<WebSaveResult> {
  return invoke<WebSaveResult>("file_save_bytes_to_folder", {
    targetDir,
    fileName,
    bytes,
  });
}

export async function fileDownloadUrlToFolder(
  targetDir: string,
  url: string,
): Promise<WebSaveResult> {
  return invoke<WebSaveResult>("file_download_url_to_folder", { targetDir, url });
}

export async function fileCleanupStaged(paths: string[]): Promise<void> {
  if (!isTauriEnv() || paths.length === 0) return;
  return invoke<void>("file_cleanup_staged", { paths });
}

export type TrimSaveMode = "copy" | "save_as" | "overwrite";

export interface VideoTrimProgress {
  percent: number;
}

export async function videoTrim(params: {
  sourcePath: string;
  startMs: number;
  endMs: number;
  mode: TrimSaveMode;
  customOutputPath?: string | null;
}): Promise<string> {
  return invoke<string>("video_trim", {
    sourcePath: params.sourcePath,
    startMs: Math.max(0, Math.round(params.startMs)),
    endMs: Math.max(0, Math.round(params.endMs)),
    mode: params.mode,
    customOutputPath: params.customOutputPath ?? null,
  });
}
