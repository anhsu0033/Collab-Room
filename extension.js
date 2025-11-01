"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deactivate = exports.activate = void 0;
const vscode = __importStar(require("vscode"));
const collabRoomProvider_1 = require("./collabRoomProvider");
const fileSync_1 = require("./fileSync");
const commandRunner_1 = require("./commandRunner");
const deploymentManager_1 = require("./deploymentManager");
const gitIntegration_1 = require("./gitIntegration");
let collabRoomProvider;
let fileSync;
let commandRunner;
let deploymentManager;
let gitIntegration;
function activate(context) {
    console.log('Collab Room extension is now active!');
    // Initialize providers
    collabRoomProvider = new collabRoomProvider_1.CollabRoomProvider(context);
    fileSync = new fileSync_1.FileSync(context, collabRoomProvider);
    commandRunner = new commandRunner_1.CommandRunner(context, collabRoomProvider);
    deploymentManager = new deploymentManager_1.DeploymentManager(context, collabRoomProvider);
    gitIntegration = new gitIntegration_1.GitIntegration(context, collabRoomProvider);
    // Register tree data providers
    vscode.window.registerTreeDataProvider('collabRoom.teamView', collabRoomProvider.teamProvider);
    vscode.window.registerTreeDataProvider('collabRoom.projectView', collabRoomProvider.projectProvider);
    vscode.window.registerTreeDataProvider('collabRoom.deploymentView', collabRoomProvider.deploymentProvider);
    // Register commands
    const commands = [
        vscode.commands.registerCommand('collabRoom.connect', async () => {
            await collabRoomProvider?.connect();
        }),
        vscode.commands.registerCommand('collabRoom.disconnect', async () => {
            await collabRoomProvider?.disconnect();
        }),
        vscode.commands.registerCommand('collabRoom.joinRoom', async () => {
            const roomId = await vscode.window.showInputBox({
                prompt: 'Enter Room ID or URL',
                placeHolder: 'room-id-here',
                validateInput: (value) => {
                    if (!value || value.length < 3) {
                        return 'Room ID must be at least 3 characters';
                    }
                    return null;
                }
            });
            if (roomId) {
                await collabRoomProvider?.joinRoom(roomId);
            }
        }),
        vscode.commands.registerCommand('collabRoom.syncFiles', async () => {
            if (!fileSync) {
                vscode.window.showErrorMessage('File sync not initialized');
                return;
            }
            if (!collabRoomProvider?.isConnected()) {
                vscode.window.showWarningMessage('Not connected to Collab Room');
                return;
            }
            const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
            if (!workspaceFolder) {
                vscode.window.showErrorMessage('No workspace folder open');
                return;
            }
            try {
                vscode.window.withProgress({
                    location: vscode.ProgressLocation.Notification,
                    title: 'Syncing files...',
                    cancellable: false
                }, async () => {
                    await fileSync.syncFiles(workspaceFolder.uri.fsPath);
                });
            }
            catch (error) {
                vscode.window.showErrorMessage(`Sync failed: ${error}`);
            }
        }),
        vscode.commands.registerCommand('collabRoom.pullFiles', async () => {
            if (!fileSync || !collabRoomProvider?.isConnected()) {
                vscode.window.showWarningMessage('Not connected to Collab Room');
                return;
            }
            try {
                vscode.window.withProgress({
                    location: vscode.ProgressLocation.Notification,
                    title: 'Pulling latest files...',
                    cancellable: false
                }, async () => {
                    await fileSync.pullFiles();
                });
            }
            catch (error) {
                vscode.window.showErrorMessage(`Pull failed: ${error}`);
            }
        }),
        vscode.commands.registerCommand('collabRoom.runCommand', async () => {
            if (!commandRunner || !collabRoomProvider?.isConnected()) {
                vscode.window.showWarningMessage('Not connected to Collab Room');
                return;
            }
            const command = await vscode.window.showQuickPick([
                'npm install',
                'npm run build',
                'npm run test',
                'npm run lint',
                'yarn install',
                'yarn build',
                'yarn test',
                'python -m pytest',
                'go test',
                'cargo test'
            ], {
                placeHolder: 'Select a command to run across the team'
            });
            if (command) {
                try {
                    await commandRunner.executeCommand(command);
                }
                catch (error) {
                    vscode.window.showErrorMessage(`Command failed: ${error}`);
                }
            }
        }),
        vscode.commands.registerCommand('collabRoom.deploy', async () => {
            if (!deploymentManager || !collabRoomProvider?.isConnected()) {
                vscode.window.showWarningMessage('Not connected to Collab Room');
                return;
            }
            try {
                await deploymentManager.startDeployment();
            }
            catch (error) {
                vscode.window.showErrorMessage(`Deployment failed: ${error}`);
            }
        }),
        vscode.commands.registerCommand('collabRoom.showPanel', () => {
            collabRoomProvider?.showWebviewPanel();
        }),
        // Git commands
        vscode.commands.registerCommand('collabRoom.gitStatus', async () => {
            await gitIntegration?.gitStatus();
        }),
        vscode.commands.registerCommand('collabRoom.gitCommit', async () => {
            const message = await vscode.window.showInputBox({
                prompt: 'Enter commit message',
                placeHolder: 'Collaborative commit'
            });
            if (message) {
                await gitIntegration?.gitCommit(message);
            }
        }),
        vscode.commands.registerCommand('collabRoom.gitPush', async () => {
            await gitIntegration?.gitPush();
        }),
        vscode.commands.registerCommand('collabRoom.gitPull', async () => {
            await gitIntegration?.gitPull();
        })
    ];
    // Register all commands
    commands.forEach(cmd => context.subscriptions.push(cmd));
    // Set up file watchers for auto-sync
    if (vscode.workspace.workspaceFolders) {
        const workspaceFolder = vscode.workspace.workspaceFolders[0];
        const fileWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(workspaceFolder, '**/*'), false, // ignoreCreateEvents
        false, // ignoreChangeEvents
        false // ignoreDeleteEvents
        );
        fileWatcher.onDidCreate((uri) => {
            if (shouldSyncFile(uri) && collabRoomProvider?.isConnected()) {
                fileSync?.handleFileChange(uri, 'created');
            }
        });
        fileWatcher.onDidChange((uri) => {
            if (shouldSyncFile(uri) && collabRoomProvider?.isConnected()) {
                fileSync?.handleFileChange(uri, 'changed');
            }
        });
        fileWatcher.onDidDelete((uri) => {
            if (shouldSyncFile(uri) && collabRoomProvider?.isConnected()) {
                fileSync?.handleFileChange(uri, 'deleted');
            }
        });
        context.subscriptions.push(fileWatcher);
    }
    // Auto-connect if settings are configured
    const config = vscode.workspace.getConfiguration('collabRoom');
    const serverUrl = config.get('serverUrl');
    if (serverUrl) {
        // Try to restore previous session
        const savedToken = context.globalState.get('collabRoom.token');
        const savedRoomId = context.globalState.get('collabRoom.roomId');
        if (savedToken && savedRoomId) {
            setTimeout(async () => {
                try {
                    await collabRoomProvider?.restoreSession(savedToken, savedRoomId);
                }
                catch (error) {
                    console.log('Failed to restore session:', error);
                }
            }, 1000);
        }
    }
    // Status bar item
    const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    statusBarItem.command = 'collabRoom.showPanel';
    statusBarItem.show();
    context.subscriptions.push(statusBarItem);
    // Update status bar based on connection status
    const updateStatusBar = () => {
        if (collabRoomProvider?.isConnected()) {
            const roomInfo = collabRoomProvider.getCurrentRoom();
            statusBarItem.text = `$(live-share) ${roomInfo?.name || 'Connected'}`;
            statusBarItem.tooltip = `Connected to Collab Room: ${roomInfo?.name || 'Unknown'}`;
            statusBarItem.backgroundColor = undefined;
        }
        else {
            statusBarItem.text = '$(circle-large-outline) Collab Room';
            statusBarItem.tooltip = 'Not connected to Collab Room';
            statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
        }
    };
    // Listen for connection status changes
    collabRoomProvider?.onConnectionStatusChanged(updateStatusBar);
    updateStatusBar(); // Initial update
}
exports.activate = activate;
function deactivate() {
    if (collabRoomProvider) {
        collabRoomProvider.disconnect();
    }
}
exports.deactivate = deactivate;
function shouldSyncFile(uri) {
    const fileName = uri.fsPath;
    // Skip common non-essential files and directories
    const skipPatterns = [
        /node_modules/,
        /\.git/,
        /\.vscode/,
        /\.DS_Store/,
        /Thumbs\.db/,
        /\.log$/,
        /\.tmp$/,
        /\.temp$/,
        /dist/,
        /build/,
        /out/,
        /\.next/,
        /__pycache__/,
        /\.pyc$/
    ];
    return !skipPatterns.some(pattern => pattern.test(fileName));
}
//# sourceMappingURL=extension.js.map