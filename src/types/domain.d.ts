/** RGB triple with values in 0..255. */
export type RGB = [number, number, number];

/** 94-LED frame buffer as RGB triples. */
export type Frame = RGB[];

/** Parsed preset or uploaded frame source. */
export interface ParsedPreset {
  name: string | null;
  description: string | null;
  frames: Frame[];
  keypress: Frame | null;
}

/** Device metadata returned by CMD_INFO (0x10). */
export interface DeviceInfo {
  name: string;
  firmware: string;
  firmwareMajor: number;
  firmwareMinor: number;
  variant: number;
}

/** Result returned by Keyboard.saveProfile(). */
export interface SaveProfileResult {
  want: Uint8Array;
  got: Uint8Array;
  exact: boolean;
}

/** Progress payload emitted during Keyboard.uploadAnimation(). */
export interface UploadProgress {
  phase: 'store' | 'frames';
  frame: number;
  frames: number;
}

/** One physical key entry in the 87-key TKL geometry map. */
export interface TklKey {
  index: number;
  name: string;
  label: string;
  row: number;
  x: number;
  w: number;
}

export type ProfileId = 1 | 2 | 3;
export type PreviewMode = 'keyboard' | 'source';
export type DeckTab = 'upload' | 'keypress' | 'live';
export type SourceKind = 'pattern' | 'file';
export type PatternName = 'solid' | 'breathe' | 'gradient';
export type KeypressMode = 'match' | 'clear' | 'keep';
export type Theme = 'dark' | 'light';
export type ConnectionStatus =
  'offline' | 'connecting' | 'connected' | 'unsupported';
export type LcdTone = 'normal' | 'accent' | 'error';

export interface SourceState {
  kind: SourceKind;
  patternName: PatternName;
  patternColor: string;
  patternFrames: number;
  frames: Frame[];
  keypress: Frame | null;
  label: string;
  error: string | null;
  fileName: string | null;
}

export interface FolderFileEntry {
  name: string;
  handle: FileSystemFileHandle;
}

export interface FilesState {
  supported: boolean;
  folderName: string | null;
  folderHandle: FileSystemDirectoryHandle | null;
  entries: FolderFileEntry[];
  activeFileName: string | null;
  activeFileHandle: FileSystemFileHandle | null;
  dirty: boolean;
}

export interface UploadOptionsState {
  keypressMode: KeypressMode;
  reactive: boolean;
  delayMs: number;
}

export interface LiveState {
  color: string;
  seconds: number;
  running: boolean;
  remaining: number;
}

export interface LcdState {
  message: string;
  counter: string;
  tone: LcdTone;
  progress: number | null;
}

export interface AppState {
  theme: Theme;
  connection: ConnectionStatus;
  deviceInfo: DeviceInfo | null;
  activeProfile: ProfileId | null;
  selectedProfile: ProfileId;
  brightness: number;
  profiles: Record<ProfileId, Frame | null>;
  previewMode: PreviewMode;
  deckTab: DeckTab;
  source: SourceState;
  uploadOptions: UploadOptionsState;
  keypressColor: string;
  keypressReactive: boolean;
  live: LiveState;
  files: FilesState;
  lcd: LcdState;
  hoverText: string | null;
  busy: string | null;
  filesDrawerOpen: boolean;
  optionsOpen: boolean;
}

/** Transport-agnostic HID device interface required by Keyboard. */
export interface HidTransport {
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
  addEventListener(
    type: 'inputreport',
    listener: (event: HIDInputReportEvent) => void,
  ): void;
  removeEventListener(
    type: 'inputreport',
    listener: (event: HIDInputReportEvent) => void,
  ): void;
}
