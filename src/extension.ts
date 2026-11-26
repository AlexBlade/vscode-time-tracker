import moment from 'moment';
import 'moment-duration-format';
import path from 'path';
import * as vscode from 'vscode';
import { TimeTracker } from './tracker/TimeTracker';
import { TimeTrackerState } from './tracker/TimeTrackerState';

const tracker: TimeTracker = new TimeTracker();
let statusBarItem: vscode.StatusBarItem;
let useCompactStatusPanel = false;
let autoResume = true;

let ICON_STARTED = '$(debug-start)';
let ICON_STOPPED = '$(debug-stop)';
let ICON_PAUSED = '$(debug-pause)';

const COMMAND_START = "timetracker.start";
const COMMAND_STOP = "timetracker.stop";
const COMMAND_PAUSE = "timetracker.pause";
const COMMAND_RESUME = "timetracker.resume";
const COMMAND_RECOMPUTE = "timetracker.recompute";

export async function activate(context: vscode.ExtensionContext): Promise<void> {
	context.subscriptions.push(
		vscode.commands.registerCommand(COMMAND_START, async () => {
			if (await tracker.start(updateStatusBarItem)) {
				updateStatusBarItem(tracker);
			}
		}),
		vscode.commands.registerCommand(COMMAND_STOP, async () => {
			if (await tracker.stop()) {
				updateStatusBarItem(tracker);
			}
		}),
		vscode.commands.registerCommand(COMMAND_PAUSE, async () => {
			if (tracker.state === TimeTrackerState.Started) {
				if (await tracker.pause()) {
					updateStatusBarItem(tracker);
				}
			}
		}),
		vscode.commands.registerCommand(COMMAND_RESUME, async () => {
			if (await tracker.continue()) {
				updateStatusBarItem(tracker);
			}
		}),
		vscode.commands.registerCommand(COMMAND_RECOMPUTE, async () => {
			if (await tracker.recompute()) {
				updateStatusBarItem(tracker);
			}
		})
	);

	statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 1000);

	context.subscriptions.push(statusBarItem);

	context.subscriptions.push(
		vscode.window.onDidChangeVisibleTextEditors(() => {
			void reactOnActions();
		}),
		vscode.window.onDidChangeActiveTextEditor(() => {
			void reactOnActions();
		}),
		vscode.window.onDidChangeTextEditorSelection((e) => {
			if (path.basename(e.textEditor.document.fileName) !== tracker.dataFileName) {
				void reactOnActions();
			}
		}),
		vscode.workspace.onDidChangeWorkspaceFolders(async () => {
			if (tracker.state !== TimeTrackerState.Stopped) {
				await tracker.stop();
			}
			tracker.refreshWorkspace();
			updateStatusBarItem(tracker);
		}),
		vscode.workspace.onDidChangeConfiguration(event => {
			if (event.affectsConfiguration('timetracker.pauseAfter')) {
				tracker.maxIdleTimeBeforeCloseSession = vscode.workspace.getConfiguration('timetracker').pauseAfter;
			}
			if (event.affectsConfiguration('timetracker.autoResume')) {
				autoResume = vscode.workspace.getConfiguration('timetracker').autoResume;
				updateStatusBarItem(tracker);
			}
			if (event.affectsConfiguration('timetracker.useCompactStatusPanel')) {
				useCompactStatusPanel = vscode.workspace.getConfiguration('timetracker').useCompactStatusPanel;
				ICON_STARTED = useCompactStatusPanel ? '$(watch)' : '$(debug-start)';
				ICON_STOPPED = useCompactStatusPanel ? '' : '$(debug-stop)';
				updateStatusBarItem(tracker);
			}
		})
	);

	const config = vscode.workspace.getConfiguration('timetracker');

	const autoStartTimeTracking = config.autostart.autoStartTimeTracking;
	const autoCreateTimeTrackingFile = config.autostart.autoCreateTimeTrackingFile;
	const askAboutStart = config.autostart.askAboutAutoStart;
	const pauseAfter = config.pauseAfter;
	autoResume = config.autoResume;
	useCompactStatusPanel = config.useCompactStatusPanel;

	if (useCompactStatusPanel) {
		ICON_STARTED = '$(watch)';
		ICON_STOPPED = '';
	}

	tracker.maxIdleTimeBeforeCloseSession = pauseAfter;

	if (autoStartTimeTracking) {
		if (autoCreateTimeTrackingFile) {
			if (askAboutStart) {
				await askToStart('Do you want to create time tracker storage and start time tracking?');
			} else {
				await tracker.start(updateStatusBarItem);
			}
		} else if (await tracker.hasStorageFile()) {
			if (askAboutStart) {
				await askToStart('Do you want to start time tracking?');
			} else {
				await tracker.start(updateStatusBarItem);
			}
		}
	}

	updateStatusBarItem(tracker);
}

async function askToStart(message: string): Promise<void> {
	const value = await vscode.window.showInformationMessage(message, 'Yes', 'No');
	if (value === 'Yes' && await tracker.start(updateStatusBarItem)) {
		updateStatusBarItem(tracker);
	}
}

async function reactOnActions(): Promise<void> {
	switch (tracker.state) {
		case TimeTrackerState.Started:
			tracker.resetIdleTime();
			break;
		case TimeTrackerState.Paused:
			if (autoResume && tracker.isAutoPaused && await tracker.continue()) {
				updateStatusBarItem(tracker);
			}
			break;
		case TimeTrackerState.Stopped:
			break;
	}
}

function updateStatusBarItem(timeTracker: TimeTracker) {
	const data = timeTracker.trackedData;
	if (!data) {
		statusBarItem.hide();
		statusBarItem.command = undefined;
		statusBarItem.tooltip = undefined;
		return;
	}

	const currentSessionSeconds = timeTracker.currentSession?.currentDuration() ?? 0;
	const totalSeconds = data.totalTime + currentSessionSeconds;
	const icon = timeTracker.state === TimeTrackerState.Started ? ICON_STARTED : timeTracker.state === TimeTrackerState.Stopped ? ICON_STOPPED : ICON_PAUSED;
	const state = timeTracker.state === TimeTrackerState.Started ? 'Active' : timeTracker.state === TimeTrackerState.Stopped ? 'Inactive' : 'Paused';

	const currentSessionTime = moment.duration(currentSessionSeconds, 's').format('hh:mm:ss', { trim: false });
	const totalTime = moment.duration(totalSeconds, 's').format('hh:mm', { trim: false });

	if (useCompactStatusPanel) {
		statusBarItem.text = `${icon}${totalTime}+${currentSessionTime}`;
	} else {
		statusBarItem.text = `${icon} ${state}   Editor activity: ${totalTime}   Current session: ${currentSessionTime}`;
	}
	statusBarItem.tooltip = `Editor activity tracking\nState: ${state}   Total editor activity: ${totalTime}   Current session: ${currentSessionTime}\n${timeTracker.state === TimeTrackerState.Paused && timeTracker.isAutoPaused && autoResume ? 'Resumes automatically on editor activity.' : timeTracker.state === TimeTrackerState.Paused ? 'Resume with Time Tracker: Resume.' : 'Time counts while tracking is active; inactivity triggers auto-pause according to timetracker.pauseAfter.'}`;
	statusBarItem.command = timeTracker.state === TimeTrackerState.Started
		? COMMAND_STOP
		: timeTracker.state === TimeTrackerState.Paused ? COMMAND_RESUME : COMMAND_START;
	statusBarItem.show();
}

export async function deactivate(): Promise<void> {
	await tracker.dispose();
}
