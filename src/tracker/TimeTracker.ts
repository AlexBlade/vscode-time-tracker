import * as vscode from 'vscode';
import { TimeTrackerState } from './TimeTrackerState';
import { TrackedData } from './TrackedData';
import { TrackedSession } from './TrackedSession';
import { TTimeTrackerAction } from './Types';

export class TimeTracker {
    public readonly dataFileName = '.timetracker';
    private _maxIdleTimeBeforeCloseSession: number = 120;
    set maxIdleTimeBeforeCloseSession(value: number) {
        this._maxIdleTimeBeforeCloseSession = value;
    }
    get maxIdleTimeBeforeCloseSession() {
        return this._maxIdleTimeBeforeCloseSession;
    }

    private _state: TimeTrackerState;
    get state(): TimeTrackerState {
        return this._state;
    }
    private _pauseReason?: 'manual' | 'idle';
    public get isAutoPaused(): boolean {
        return this._pauseReason === 'idle';
    }
    private _trackedData?: TrackedData;
    public get trackedData() {
        return this._trackedData;
    }

    private _currentSession?: TrackedSession;
    public get currentSession() {
        return this._currentSession;
    }

    private _idleTime: number = 0;
    public get idleTime() {
        return this._idleTime;
    }

    private _onActiveStateTick?: TTimeTrackerAction;

    private _tickTimer?: NodeJS.Timeout;
    private _checkpointTicks = 0;
    private _checkpointPending = false;
    private _autoPauseBlocked = false;
    private _transitionPending = false;

    constructor() {
        this._state = TimeTrackerState.Stopped;
    }

    private getWorkspaceStorageUri(): vscode.Uri | undefined {
        const folder = vscode.workspace.workspaceFolders?.[0];
        return folder ? vscode.Uri.joinPath(folder.uri, this.dataFileName) : undefined;
    }

    private getTrackedData(): TrackedData | undefined {
        const storageUri = this.getWorkspaceStorageUri();
        if (!storageUri) {
            return undefined;
        }
        if (!this._trackedData || this._trackedData.storageUri.toString() !== storageUri.toString()) {
            return new TrackedData(storageUri);
        }
        return this._trackedData;
    }

    public async hasStorageFile(): Promise<boolean> {
        const trackedData = this.getTrackedData();
        return trackedData ? trackedData.exists() : false;
    }

    public refreshWorkspace() {
        if (this._state === TimeTrackerState.Stopped) {
            this._trackedData = undefined;
        }
    }

    private startTickTimer() {
        this.stopTickTimer();
        this._tickTimer = setInterval(() => {
            this._checkpointTicks++;
            if (this._currentSession && this._trackedData
                && this._checkpointTicks >= 5 && !this._checkpointPending) {
                const session = this._currentSession;
                const trackedData = this._trackedData;
                this._checkpointTicks = 0;
                this._checkpointPending = true;
                void trackedData.updateActiveSession(session).then(
                    () => {
                        this._checkpointTicks = 0;
                        this._checkpointPending = false;
                    },
                    () => {
                        this._checkpointTicks = 0;
                        this._checkpointPending = false;
                    }
                );
            }
            if (this._onActiveStateTick) {
                this._onActiveStateTick(this);
            }
            if (this._maxIdleTimeBeforeCloseSession > 0) {
                this._idleTime++;
            }
            if (this._maxIdleTimeBeforeCloseSession > 0
                && this.idleTime >= this._maxIdleTimeBeforeCloseSession
                && !this._autoPauseBlocked) {
                void this.pause('idle').then(paused => {
                    if (!paused && this._state === TimeTrackerState.Started) {
                        this._autoPauseBlocked = true;
                    }
                });
            }
        }, 1000);
    }

    private stopTickTimer() {
        if (this._tickTimer) {
            clearInterval(this._tickTimer);
            this._tickTimer = undefined;
        }
    }

    public async start(action?: TTimeTrackerAction): Promise<boolean> {
        if (this._transitionPending) {
            return false;
        }
        if (this._currentSession && this._state === TimeTrackerState.Started) {
            vscode.window.showInformationMessage('Another time tracking session is already active, stop previous to start the new one');
            return false;
        }

        const trackedData = this.getTrackedData();
        if (!trackedData) {
            vscode.window.showWarningMessage('Open a workspace folder before starting time tracking.');
            return false;
        }
        const session = new TrackedSession(true);
        this._transitionPending = true;
        let saved: boolean;
        try {
            saved = await trackedData.beginSession(session);
        } finally {
            this._transitionPending = false;
        }
        if (!saved || this.getWorkspaceStorageUri()?.toString() !== trackedData.storageUri.toString()) {
            return false;
        }
        this._trackedData = trackedData;
        this._state = TimeTrackerState.Started;
        this._pauseReason = undefined;
        this._currentSession = session;
        this._checkpointTicks = 0;
        this._onActiveStateTick = action;
        this.startTickTimer();

        return true;
    }

    public async pause(reason: 'manual' | 'idle' = 'manual'): Promise<boolean> {
        if (this._transitionPending || !this._currentSession || this._state !== TimeTrackerState.Started) {
            return false;
        }
        const session = this._currentSession;
        session.stop();
        if (!this._trackedData) {
            return false;
        }
        this._transitionPending = true;
        let saved: boolean;
        try {
            saved = await this._trackedData.addSession(session);
        } finally {
            this._transitionPending = false;
        }
        if (!saved) {
            this._autoPauseBlocked = true;
            return false;
        }
        delete this._currentSession;
        this._state = TimeTrackerState.Paused;
        this._pauseReason = reason;
        this.stopTickTimer();
        this._idleTime = 0;
        if (this._onActiveStateTick) {
            this._onActiveStateTick(this);
        }
        return true;
    }

    public async continue(): Promise<boolean> {
        if (this._transitionPending || this._state !== TimeTrackerState.Paused) {
            return false;
        }
        const trackedData = this.getTrackedData();
        if (!trackedData) {
            vscode.window.showWarningMessage('Open a workspace folder before resuming time tracking.');
            return false;
        }
        const session = new TrackedSession(true);
        this._transitionPending = true;
        let saved: boolean;
        try {
            saved = await trackedData.beginSession(session);
        } finally {
            this._transitionPending = false;
        }
        if (!saved || this.getWorkspaceStorageUri()?.toString() !== trackedData.storageUri.toString()) {
            return false;
        }
        this._trackedData = trackedData;
        this._state = TimeTrackerState.Started;
        this._pauseReason = undefined;
        this._currentSession = session;
        this._checkpointTicks = 0;
        this.startTickTimer();
        return true;
    }

    public async stop(): Promise<boolean> {
        if (this._transitionPending) {
            return false;
        }
        if (this._state === TimeTrackerState.Paused) {
            this._state = TimeTrackerState.Stopped;
            this._pauseReason = undefined;
            this._idleTime = 0;
            if (this._onActiveStateTick) {
                this._onActiveStateTick(this);
            }
            return true;
        }
        if (this._currentSession && this._state === TimeTrackerState.Started) {
            const session = this._currentSession;
            session.stop();
            if (!this._trackedData) {
                return false;
            }
            this._transitionPending = true;
            let saved: boolean;
            try {
                saved = await this._trackedData.addSession(session);
            } finally {
                this._transitionPending = false;
            }
            if (!saved) {
                this._autoPauseBlocked = true;
                return false;
            }
            delete this._currentSession;
            this._state = TimeTrackerState.Stopped;
            this._pauseReason = undefined;
            this.stopTickTimer();
            this._idleTime = 0;
            if (this._onActiveStateTick) {
                this._onActiveStateTick(this);
            }
            return true;
        } else {
            vscode.window.showInformationMessage('No tracking session is already active');
            return false;
        }
    }

    public resetIdleTime() {
        this._idleTime = 0;
        this._autoPauseBlocked = false;
    }

    public async dispose(): Promise<void> {
        if (this._state !== TimeTrackerState.Stopped) {
            await this.stop();
        }
        this.stopTickTimer();
    }

    public async recompute(): Promise<boolean> {
        return this.trackedData ? this.trackedData.recomputeTotalTime() : false;
    }
}
