interface ReaderJob {
  id: string;
  tabId: number;
  documentId: string;
  index: number;
  total: number;
  paused: boolean;
}
interface Traffic {
  active: number;
  waiting: number;
  until: number;
}
type PlayerStart = {type: 'start'; id: string; index: number; chunks: string[]; speed: number};
type PlayerCommand = PlayerStart | {type: 'status'} | {type: 'speed'; id: string; speed: number}
  | {type: 'pause' | 'stop' | 'resume'; id: string};
type PopupAction = 'start' | 'pause' | 'resume' | 'stop' | 'speed' | 'status';
type PopupCommand = {type: PopupAction; tabId?: number; speed: number};
type PlayerEvent = {type: 'reserve'; id: string} | {type: 'cooldown'; delay: number}
  | {type: 'failure'; id: string; message: string} | {type: 'progress'; id: string; index: number}
  | ({type: 'traffic'; id: string} & Traffic);
type WorkerMessage = (PopupCommand | PlayerEvent) & {target: 'worker'};
type Indicator = {finished: true} | (Traffic & {finished?: false});
type IndicatorMessage = Indicator & {target: 'reader-indicator'};
type ReaderMessage = WorkerMessage | IndicatorMessage | (PlayerCommand & {target: 'player'});
interface ReaderReply extends Partial<Traffic> {
  id?: string; playing?: boolean; index?: number; speed?: number; job?: ReaderJob;
  message?: string; key?: string; wait?: number; error?: string;
}
interface SessionData {
  job?: ReaderJob; chunks?: string[]; apiKey?: string; message?: string;
  speed?: number; starts?: number[]; nextStart?: number;
}
interface StorageArea<T> {
  get<K extends keyof T>(keys: K | K[]): Promise<Pick<T, K>>;
  set(values: Partial<T>): Promise<void>;
  remove(keys: keyof T | (keyof T)[]): Promise<void>;
}
type Sender = {id?: string; url?: string};
type Listener = (msg: ReaderMessage, sender: Sender, reply: (response: ReaderReply) => void) => true | void;
interface ChromeEvent<T> { addListener(listener: T): void }
type TabNavigation = {frameId: number; tabId: number; documentId: string};
declare var removeReaderIndicator: (() => void) | undefined;

declare namespace chrome {
  namespace storage {
    const session: StorageArea<SessionData>;
    const local: StorageArea<{rememberedKey?: string; apiKey?: string}> & {
      setAccessLevel(options: {accessLevel: 'TRUSTED_CONTEXTS'}): Promise<void>;
    };
  }
  namespace runtime {
    const id: string;
    function getURL(path: string): string;
    function openOptionsPage(): Promise<void>;
    function getContexts(options: {contextTypes: ['OFFSCREEN_DOCUMENT']; documentUrls: string[]}): Promise<unknown[]>;
    function sendMessage(message: ReaderMessage): Promise<ReaderReply>;
    const onMessage: ChromeEvent<Listener> & {removeListener(listener: Listener): void};
  }
  namespace scripting {
    function executeScript<T>(options: {target: {tabId: number}; func: () => T}): Promise<{documentId: string; result: T}[]>;
    function executeScript(options: {target: {tabId: number; documentIds: string[]}; files: string[]}): Promise<unknown>;
  }
  namespace tabs {
    function query(options: {active: true; currentWindow: true}): Promise<{id: number}[]>;
    function sendMessage(tabId: number, msg: IndicatorMessage, options: {documentId: string}): Promise<unknown>;
    const onRemoved: ChromeEvent<(id: number) => void>;
  }
  namespace action { function setBadgeText(options: {tabId: number; text: string}): Promise<void> }
  namespace alarms {
    function clear(name: string): Promise<boolean>;
    function create(name: string, options: {periodInMinutes: number}): Promise<void>;
    const onAlarm: ChromeEvent<(alarm: {name: string}) => void>;
  }
  namespace webNavigation {
    const onCommitted: ChromeEvent<(event: TabNavigation) => void>;
    const onHistoryStateUpdated: typeof onCommitted;
  }
  namespace offscreen {
    function createDocument(options: {url: string; reasons: ('AUDIO_PLAYBACK' | 'BLOBS')[]; justification: string}): Promise<void>;
    function closeDocument(): Promise<void>;
  }
}
