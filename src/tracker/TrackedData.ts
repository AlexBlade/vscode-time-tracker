import moment from 'moment';
import * as vscode from 'vscode';
import { ISessionInfo, TrackedSession } from './TrackedSession';

export class TrackedData {
    private readonly _storageUri: vscode.Uri;

    public get storageUri() {
        return this._storageUri;
    }

    private _sessions: ISessionInfo[];
    public get sessions() {
        return this._sessions;
    }

    private _totalTime: number;
    public get totalTime() {
        return this._totalTime;
    }

    private _activeSession?: ISessionInfo;
    private _operationQueue: Promise<void> = Promise.resolve();
    private _lastReadError?: string;
    private _lastWriteError?: string;
    private _loadedContent?: Uint8Array;

    constructor(storageUri: vscode.Uri) {
        this._storageUri = storageUri;
        this._sessions = [];
        this._totalTime = 0;
    }

    public async exists(): Promise<boolean> {
        try {
            await vscode.workspace.fs.stat(this._storageUri);
            return true;
        } catch (error) {
            if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') {
                return false;
            }
            this.showStorageError('read', error);
            return false;
        }
    }

    public recomputeTotalTime(): Promise<boolean> {
        return this.runExclusive(async () => {
            if (!(await this.load())) {
                return false;
            }
            const sessions = this._sessions.map(session => ({
                ...session,
                duration: session.end.diff(session.begin, 's')
            }));
            return this.persist(sessions, this._activeSession);
        });
    }

    public addSession(session: TrackedSession): Promise<boolean> {
        return this.runExclusive(async () => {
            if (!(await this.load())) {
                return false;
            }
            return this.persist([...this._sessions, session.export()], undefined);
        });
    }

    public beginSession(session: TrackedSession): Promise<boolean> {
        return this.runExclusive(async () => {
            if (!(await this.load())) {
                return false;
            }
            const sessions = this._activeSession
                ? [...this._sessions, this._activeSession]
                : this._sessions;
            return this.persist(sessions, session.checkpoint());
        });
    }

    public updateActiveSession(session: TrackedSession): Promise<boolean> {
        return this.runExclusive(async () => {
            if (!(await this.load())) {
                return false;
            }
            return this.persist(this._sessions, session.checkpoint());
        });
    }

    private async load(): Promise<boolean> {
        let content: Uint8Array;
        try {
            content = await vscode.workspace.fs.readFile(this._storageUri);
        } catch (error) {
            if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') {
                this._sessions = [];
                this._totalTime = 0;
                this._activeSession = undefined;
                this._lastReadError = undefined;
                this._loadedContent = undefined;
                return true;
            }
            this.showStorageError('read', error);
            return false;
        }

        try {
            const data: unknown = JSON.parse(Buffer.from(content).toString('utf8'));
            if (!this.isStoredData(data)) {
                throw new Error('invalid .timetracker structure');
            }
            this._sessions = data.sessions.map(session => ({
                begin: moment(session.begin),
                end: moment(session.end),
                duration: session.duration
            }));
            this._totalTime = this._sessions.reduce((total, session) => total + session.duration, 0);
            this._activeSession = data.activeSession ? {
                begin: moment(data.activeSession.begin),
                end: moment(data.activeSession.end),
                duration: data.activeSession.duration
            } : undefined;
            this._loadedContent = content;
            this._lastReadError = undefined;
            return true;
        } catch (error) {
            this.showStorageError('read', error);
            return false;
        }
    }

    private async persist(sessions: ISessionInfo[], activeSession: ISessionInfo | undefined): Promise<boolean> {
        const totalTime = sessions.reduce((total, session) => total + session.duration, 0);
        const temporaryUri = this._storageUri.with({ path: `${this._storageUri.path}.tmp` });
        try {
            if (!(await this.storageMatchesLoadedContent())) {
                throw new Error('The .timetracker file changed outside this extension. Your changes were not saved; resolve the file conflict and try again.');
            }
            const serialized = JSON.stringify({
                total: totalTime,
                sessions,
                activeSession
            }, null, vscode.workspace.getConfiguration('timetracker').dotTimeTrackerIndent);
            if (serialized === undefined) {
                throw new Error('Unable to serialize time tracking data.');
            }
            // Stage the data beside the destination before replacing it.
            await vscode.workspace.fs.writeFile(temporaryUri, Buffer.from(serialized, 'utf8'));
            if (!(await this.storageMatchesLoadedContent())) {
                throw new Error('The .timetracker file changed outside this extension. Your changes were not saved; resolve the file conflict and try again.');
            }
            await vscode.workspace.fs.rename(temporaryUri, this._storageUri, { overwrite: true });

            this._loadedContent = Buffer.from(serialized, 'utf8');
            this._sessions = sessions;
            this._totalTime = totalTime;
            this._activeSession = activeSession;
            this._lastWriteError = undefined;
            return true;
        } catch (error) {
            this.showStorageError('write', error);
            return false;
        }
    }

    private async storageMatchesLoadedContent(): Promise<boolean> {
        let currentContent: Uint8Array | undefined;
        try {
            currentContent = await vscode.workspace.fs.readFile(this._storageUri);
        } catch (error) {
            if (!(error instanceof vscode.FileSystemError) || error.code !== 'FileNotFound') {
                throw error;
            }
        }
        if (!currentContent || !this._loadedContent) {
            return currentContent === this._loadedContent;
        }
        return Buffer.from(currentContent).equals(Buffer.from(this._loadedContent));
    }

    private runExclusive<T>(operation: () => Promise<T>): Promise<T> {
        // Serialize read-modify-write operations so timer checkpoints cannot overwrite each other.
        const result = this._operationQueue.then(operation, operation);
        this._operationQueue = result.then(() => undefined, () => undefined);
        return result;
    }

    private showStorageError(action: 'read' | 'write', error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        const previousMessage = action === 'read' ? this._lastReadError : this._lastWriteError;
        if (previousMessage === message) {
            return;
        }
        if (action === 'read') {
            this._lastReadError = message;
        } else {
            this._lastWriteError = message;
        }
        void vscode.window.showErrorMessage(`Unable to ${action} stored time tracking data: ${message}`);
    }

    private isStoredData(data: unknown): data is { total: number; sessions: Array<{ begin: string; end: string; duration: number }>; activeSession?: { begin: string; end: string; duration: number } } {
        if (!data || typeof data !== 'object') {
            return false;
        }
        const value = data as { total?: unknown; sessions?: unknown; activeSession?: unknown };
        if (typeof value.total !== 'number' || !Number.isFinite(value.total) || !Array.isArray(value.sessions)) {
            return false;
        }
        const isValidSession = (session: unknown) => {
            if (!session || typeof session !== 'object') {
                return false;
            }
            const item = session as { begin?: unknown; end?: unknown; duration?: unknown };
            if (typeof item.begin !== 'string' || typeof item.end !== 'string'
                || typeof item.duration !== 'number' || !Number.isFinite(item.duration)
                || item.duration < 0) {
                return false;
            }
            const begin = moment(item.begin);
            const end = moment(item.end);
            return begin.isValid() && end.isValid() && end.diff(begin, 's') >= 0;
        };
        return value.sessions.every(isValidSession)
            && (value.activeSession === undefined || isValidSession(value.activeSession));
    }
}
