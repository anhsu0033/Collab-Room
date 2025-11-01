import * as vscode from 'vscode'
import { CollabRoomProvider } from './collabRoomProvider'
import { FileSync } from './fileSync'
import { CommandRunner } from './commandRunner'
import { DeploymentManager } from './deploymentManager'
import { GitIntegration } from './gitIntegration'

let collabRoomProvider: CollabRoomProvider | undefined
let fileSync: FileSync | undefined
let commandRunner: CommandRunner | undefined
let deploymentManager: DeploymentManager | undefined
let gitIntegration: GitIntegration | undefined

export function activate(context: vscode.ExtensionContext) {
    console.log('Collab Room extension is now active!')

    // Initialize providers
    collabRoomProvider = new CollabRoomProvider(context)
    fileSync = new FileSync(context, collabRoomProvider)
    commandRunner = new CommandRunner(context, collabRoomProvider)
    deploymentManager = new DeploymentManager(context, collabRoomProvider)
    gitIntegration = new GitIntegration(context, collabRoomProvider)

    // Register tree data providers
    vscode.window.registerTreeDataProvider('collabRoom.teamView', collabRoomProvider.teamProvider)
    vscode.window.registerTreeDataProvider('collabRoom.projectView', collabRoomProvider.projectProvider)
    vscode.window.registerTreeDataProvider('collabRoom.deploymentView', collabRoomProvider.deploymentProvider)

    // Register commands
    const commands = [
        vscode.commands.registerCommand('collabRoom.connect', async () => {
            await collabRoomProvider?.connect()
        }),

        vscode.commands.registerCommand('collabRoom.disconnect', async () => {
            await collabRoomProvider?.disconnect()
        }),

        vscode.commands.registerCommand('collabRoom.joinRoom', async () => {
            const roomId = await vscode.window.showInputBox({
                prompt: 'Enter Room ID or URL',
                placeHolder: 'room-id-here',
                validateInput: (value) => {
                    if (!value || value.length < 3) {
                        return 'Room ID must be at least 3 characters'
                    }
                    return null
                }
            })

            if (roomId) {
                await collabRoomProvider?.joinRoom(roomId)
            }
        }),

        vscode.commands.registerCommand('collabRoom.syncFiles', async () => {
            if (!fileSync) {
                vscode.window.showErrorMessage('File sync not initialized')
                return
            }

            if (!collabRoomProvider?.isConnected()) {
                vscode.window.showWarningMessage('Not connected to Collab Room')
                return
            }

            const workspaceFolder = vscode.workspace.workspaceFolders?.[0]
            if (!workspaceFolder) {
                vscode.window.showErrorMessage('No workspace folder open')
                return
            }

            try {
                vscode.window.withProgress({
                    location: vscode.ProgressLocation.Notification,
                    title: 'Syncing files...',
                    cancellable: false
                }, async () => {
                    await fileSync!.syncFiles(workspaceFolder.uri.fsPath)
                })
            } catch (error) {
                vscode.window.showErrorMessage(`Sync failed: ${error}`)
            }
        }),

        vscode.commands.registerCommand('collabRoom.pullFiles', async () => {
            if (!fileSync || !collabRoomProvider?.isConnected()) {
                vscode.window.showWarningMessage('Not connected to Collab Room')
                return
            }

            try {
                vscode.window.withProgress({
                    location: vscode.ProgressLocation.Notification,
                    title: 'Pulling latest files...',
                    cancellable: false
                }, async () => {
                    await fileSync!.pullFiles()
                })
            } catch (error) {
                vscode.window.showErrorMessage(`Pull failed: ${error}`)
            }
        }),

        vscode.commands.registerCommand('collabRoom.runCommand', async () => {
            if (!commandRunner || !collabRoomProvider?.isConnected()) {
                vscode.window.showWarningMessage('Not connected to Collab Room')
                return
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
            })

            if (command) {
                try {
                    await commandRunner.executeCommand(command)
                } catch (error) {
                    vscode.window.showErrorMessage(`Command failed: ${error}`)
                }
            }
        }),

        vscode.commands.registerCommand('collabRoom.deploy', async () => {
            if (!deploymentManager || !collabRoomProvider?.isConnected()) {
                vscode.window.showWarningMessage('Not connected to Collab Room')
                return
            }

            try {
                await deploymentManager.startDeployment()
            } catch (error) {
                vscode.window.showErrorMessage(`Deployment failed: ${error}`)
            }
        }),

        vscode.commands.registerCommand('collabRoom.showPanel', () => {
            collabRoomProvider?.showWebviewPanel()
        }),

        // Git commands
        vscode.commands.registerCommand('collabRoom.gitStatus', async () => {
            await gitIntegration?.gitStatus()
        }),

        vscode.commands.registerCommand('collabRoom.gitCommit', async () => {
            const message = await vscode.window.showInputBox({
                prompt: 'Enter commit message',
                placeHolder: 'Collaborative commit'
            })

            if (message) {
                await gitIntegration?.gitCommit(message)
            }
        }),

        vscode.commands.registerCommand('collabRoom.gitPush', async () => {
            await gitIntegration?.gitPush()
        }),

        vscode.commands.registerCommand('collabRoom.gitPull', async () => {
            await gitIntegration?.gitPull()
        })
    ]

    // Register all commands
    commands.forEach(cmd => context.subscriptions.push(cmd))

    // Set up file watchers for auto-sync
    if (vscode.workspace.workspaceFolders) {
        const workspaceFolder = vscode.workspace.workspaceFolders[0]
        const fileWatcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(workspaceFolder, '**/*'),
            false, // ignoreCreateEvents
            false, // ignoreChangeEvents
            false  // ignoreDeleteEvents
        )

        fileWatcher.onDidCreate((uri) => {
            if (shouldSyncFile(uri) && collabRoomProvider?.isConnected()) {
                fileSync?.handleFileChange(uri, 'created')
            }
        })

        fileWatcher.onDidChange((uri) => {
            if (shouldSyncFile(uri) && collabRoomProvider?.isConnected()) {
                fileSync?.handleFileChange(uri, 'changed')
            }
        })

        fileWatcher.onDidDelete((uri) => {
            if (shouldSyncFile(uri) && collabRoomProvider?.isConnected()) {
                fileSync?.handleFileChange(uri, 'deleted')
            }
        })

        context.subscriptions.push(fileWatcher)
    }

    // Auto-connect if settings are configured
    const config = vscode.workspace.getConfiguration('collabRoom')
    const serverUrl = config.get<string>('serverUrl')
    
    if (serverUrl) {
        // Try to restore previous session
        const savedToken = context.globalState.get<string>('collabRoom.token')
        const savedRoomId = context.globalState.get<string>('collabRoom.roomId')
        
        if (savedToken && savedRoomId) {
            setTimeout(async () => {
                try {
                    await collabRoomProvider?.restoreSession(savedToken, savedRoomId)
                } catch (error) {
                    console.log('Failed to restore session:', error)
                }
            }, 1000)
        }
    }

    // Status bar item
    const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100)
    statusBarItem.command = 'collabRoom.showPanel'
    statusBarItem.show()
    context.subscriptions.push(statusBarItem)

    // Update status bar based on connection status
    const updateStatusBar = () => {
        if (collabRoomProvider?.isConnected()) {
            const roomInfo = collabRoomProvider.getCurrentRoom()
            statusBarItem.text = `$(live-share) ${roomInfo?.name || 'Connected'}`
            statusBarItem.tooltip = `Connected to Collab Room: ${roomInfo?.name || 'Unknown'}`
            statusBarItem.backgroundColor = undefined
        } else {
            statusBarItem.text = '$(circle-large-outline) Collab Room'
            statusBarItem.tooltip = 'Not connected to Collab Room'
            statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground')
        }
    }

    // Listen for connection status changes
    collabRoomProvider?.onConnectionStatusChanged(updateStatusBar)
    updateStatusBar() // Initial update
}

export function deactivate() {
    if (collabRoomProvider) {
        collabRoomProvider.disconnect()
    }
}

function shouldSyncFile(uri: vscode.Uri): boolean {
    const fileName = uri.fsPath
    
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
    ]

    return !skipPatterns.some(pattern => pattern.test(fileName))
}