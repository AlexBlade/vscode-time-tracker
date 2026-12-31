# **Time Tracker**
The <span style="font-weight: bold; color: #00cccc">Time Tracker</span> extension measures **editor activity time** in Visual Studio Code. It counts time while tracking is active, based on editor events; it cannot tell whether you are working outside the editor or reading without interacting. Start it from the Command Palette with `Time Tracker: Start`.

Editor activity time is saved in the project's `.timetracker` file. It contains the project's accumulated total, completed sessions, and a checkpoint for the active session. The file belongs to the workspace and has no author identity: this is a personal tracker that can be carried between your own devices by committing and pulling it with Git. It does not provide team or per-person reporting.

Git synchronizes file versions; it does not merge tracking sessions. If two devices change `.timetracker` independently, Git may report a content conflict. Resolve it manually before continuing; do not choose one side if it contains sessions you need. The extension checks that the file has not changed externally while saving and reports an error without replacing the changed file when it detects a conflict. Keep only one VS Code instance writing to a workspace at a time. Git cannot protect against simultaneous writes in the small interval between the final check and file replacement, and manual conflict resolution remains necessary when Git has already produced conflict markers.

By default, after 2 minutes without editor activity, tracking pauses. After an automatic pause, opening or switching to an editor, or moving the cursor, resumes tracking when `timetracker.autoResume` is enabled. A manual pause always requires `Time Tracker: Resume`. Set `timetracker.pauseAfter` to `0` to disable auto-pause.

The current session is checkpointed in `.timetracker` periodically. If Visual Studio Code closes unexpectedly, the next tracking start recovers the checkpoint as a completed session.

Time of inactivity can be changed in settings (see below).

## **Appearance variants**

The Time Tracker visualizes its work on the status bar. There are two modes awailable for choosing.

#### **Wide mode**
In this mode the status panel looks like shown on the picture below:

![Wide mode status panel](res/status-bar-panel.png)

Wide mode provides the following information:

* Activity states:
* `Active` - The Time Tracker is counting editor activity time
    * `Inactive` - The Time Tracker is stopped and is not counting time. It will not start after editing or opening file
    * `Paused` - The Time Tracker is not counting. It resumes on editor activity if `timetracker.autoResume` is enabled, or only when you run `Time Tracker: Resume` if disabled.
* Total editor activity time for the project
* Current session time: editor activity time since the last resume or start.

### **Compact mode**

If you prefer more compact interface you can enable `Use Compact Panel` in settings. In this case the status panel will look like shown below:

![Compact mode status panel](res/status-bar-panel-compact.png)

In this mode the active state is indicated by a small watches icon. The pause mode is also indicated by the icon, but in the stop mode no icon is displayed.

## **Activation / Deactivation**

#### **Using the mouse**
Just click on the status panel to start counting and click one more time to stop.

#### **Using commands**

Use `Ctrl+Shift+P` to execute Time Tracker commands.
* `Time Tracker: Start` - Activate time tracking
* `Time Tracker: Pause` - Pause time tracking
* `Time Tracker: Resume` - Resume paused time tracking
* `Time Tracker: Stop` - Deactivate time tracking

## **Configuration**

At the moment the configuration provides options described below:

**Startup behavior configuration:**

* `timetracker.autostart.autoStartTimeTracking` - Automatically start time tracking when the project (folder) is opened and `.timetracker` file already exists in the project's folder
* `timetracker.autostart.autoCreateTimeTrackingFile` - Automatically start time tracking and create `.timetracker` file if it does not exist yet
* `timetracker.autostart.askAboutAutoStart` - Ask user before automatically start time tracking

**Automatic pause and resume**
* `timetracker.pauseAfter` - Seconds without editor activity before tracking pauses (default: 120). Set to 0 to disable auto-pause. Its description explains the resume behavior.
* `timetracker.autoResume` - Resume after an automatic pause when opening or switching to an editor or moving the cursor (default: enabled). Manual pauses always require `Time Tracker: Resume`.

**Appearance**
* `timetracker.useCompactStatusPanel` - Use compact mode of the status bar. The default is false.
* `timetracker.dotTimeTrackerIndent` - Indentation of '.timetracker' file. If set to a number, it indicates the number of space characters to use as indentation. If set to a string, the string is used as indentation

Also you can setup these options via `File` -> `Preferences` -> `Settings`

![](res/settings.png)
