import * as vscode from 'vscode'
import { io, Socket } from 'socket.io-client'
import axios from 'axios'

export interface User {
    id: string
    name: string
    avatar?: string
}

export interface Room {
    id: string
    name: string
    description?: string
    members: User[]
}

export interface Project {
    id: string
    name: string
    description?: string
    roomId: string
}

export class CollabRoomProvider {
    private context: vscode.ExtensionContext
    private socket: Socket | null = null
    private connected = false
    private currentUser: User | null = null
    private currentRoom: Room | null = null
    private currentProject: Project | null = null
    private token: string | null = null
    
    public teamProvider: TeamTreeDataProvider
    public projectProvider: ProjectTreeDataProvider
    public deploymentProvider: DeploymentTreeDataProvider

    private connectionStatusCallbacks: (() => void)[] = []

    constructor(context: vscode.ExtensionContext) {
        this.context = context
        this.teamProvider = new TeamTreeDataProvider()
        this.projectProvider = new ProjectTreeDataProvider()
        this.deploymentProvider = new DeploymentTreeDataProvider()
    }

    async connect(): Promise<void> {
        const config = vscode.workspace.getConfiguration('collabRoom')
        const serverUrl = config.get<string>('serverUrl', 'http://localhost:5000')

        // Get authentication token
        this.token = await this.getAuthToken()
        if (!this.token) {
            return
        }

        try {
            // Connect to the IDE namespace
            this.socket = io(`${serverUrl}/ide`, {
                auth: {
                    token: this.token
                }
            })

            this.socket.on('connect', () => {
                console.log('Connected to Collab Room IDE bridge')
                this.connected = true
                this.updateConnectionStatus()
                vscode.window.showInformationMessage('Connected to Collab Room!')
            })

            this.socket.on('disconnect', () => {
                console.log('Disconnected from Collab Room')
                this.connected = false
                this.updateConnectionStatus()
                vscode.window.showWarningMessage('Disconnected from Collab Room')
            })

            this.socket.on('registration-error', (data) => {
                vscode.window.showErrorMessage(`Connection failed: ${data.message}`)
            })

            this.socket.on('ide-registered', (data) => {
                this.currentUser = data.user
                vscode.window.showInformationMessage(`IDE registered for ${data.user.name}`)
            })

            // Listen for team events
            this.setupTeamEventHandlers()

        } catch (error) {
            vscode.window.showErrorMessage(`Failed to connect: ${error}`)
        }
    }

    async disconnect(): Promise<void> {
        if (this.socket) {
            this.socket.disconnect()
            this.socket = null
        }
        this.connected = false
        this.currentRoom = null
        this.currentProject = null
        this.updateConnectionStatus()
        
        // Clear saved session
        await this.context.globalState.update('collabRoom.token', undefined)
        await this.context.globalState.update('collabRoom.roomId', undefined)
    }

    async joinRoom(roomId: string): Promise<void> {
        if (!this.socket || !this.connected) {
            throw new Error('Not connected to Collab Room')
        }

        const workspaceFolder = vscode.workspace.workspaceFolders?.[0]
        if (!workspaceFolder) {
            throw new Error('No workspace folder open')
        }

        // Register IDE with the server
        this.socket.emit('register-ide', {
            token: this.token,
            ideType: 'vscode',
            version: vscode.version,
            workspacePath: workspaceFolder.uri.fsPath,
            roomId
        })

        // Save session
        await this.context.globalState.update('collabRoom.roomId', roomId)

        // Load room info
        await this.loadRoomInfo(roomId)
    }

    async restoreSession(token: string, roomId: string): Promise<void> {
        this.token = token
        await this.connect()
        if (this.connected) {
            await this.joinRoom(roomId)
        }
    }

    private async getAuthToken(): Promise<string | null> {
        // Check if token exists in storage
        let token = this.context.globalState.get<string>('collabRoom.token')
        
        if (!token) {
            // Prompt for login
            const action = await vscode.window.showInformationMessage(
                'You need to authenticate with Collab Room',
                'Login',
                'Cancel'
            )

            if (action === 'Login') {
                const newToken = await this.promptForLogin()
                if (newToken) {
                    token = newToken
                    await this.context.globalState.update('collabRoom.token', token)
                }
            }
        }

        return token || null
    }

    private async promptForLogin(): Promise<string | null> {
        const config = vscode.workspace.getConfiguration('collabRoom')
        const serverUrl = config.get<string>('serverUrl', 'http://localhost:5000')

        // For simplicity, we'll use a basic username/password login
        // In production, you might want to use OAuth or open a browser
        const username = await vscode.window.showInputBox({
            prompt: 'Enter your username',
            placeHolder: 'username'
        })

        if (!username) {
            return null
        }

        const password = await vscode.window.showInputBox({
            prompt: 'Enter your password',
            password: true
        })

        if (!password) {
            return null
        }

        try {
            const response = await axios.post(`${serverUrl}/api/auth/login`, {
                username,
                password
            })

            return response.data.token
        } catch (error) {
            vscode.window.showErrorMessage('Login failed. Please check your credentials.')
            return null
        }
    }

    private async loadRoomInfo(roomId: string): Promise<void> {
        const config = vscode.workspace.getConfiguration('collabRoom')
        const serverUrl = config.get<string>('serverUrl', 'http://localhost:5000')

        try {
            const response = await axios.get(`${serverUrl}/api/rooms/${roomId}`, {
                headers: { Authorization: `Bearer ${this.token}` }
            })

            this.currentRoom = response.data.room
            if (this.currentRoom) {
                this.teamProvider.updateTeamMembers(this.currentRoom.members)
            }

            // Load projects
            const projectsResponse = await axios.get(`${serverUrl}/api/rooms/${roomId}/projects`, {
                headers: { Authorization: `Bearer ${this.token}` }
            })

            this.projectProvider.updateProjects(projectsResponse.data.projects)

            if (projectsResponse.data.projects.length > 0) {
                this.currentProject = projectsResponse.data.projects[0]
            }

        } catch (error) {
            console.error('Failed to load room info:', error)
        }
    }

    private setupTeamEventHandlers(): void {
        if (!this.socket) return

        this.socket.on('ide-connected', (data) => {
            const config = vscode.workspace.getConfiguration('collabRoom')
            const showNotifications = config.get<boolean>('showNotifications', true)
            
            if (showNotifications) {
                vscode.window.showInformationMessage(`${data.user.name} connected their ${data.ideType} IDE`)
            }
        })

        this.socket.on('ide-disconnected', (data) => {
            const config = vscode.workspace.getConfiguration('collabRoom')
            const showNotifications = config.get<boolean>('showNotifications', true)
            
            if (showNotifications) {
                vscode.window.showInformationMessage(`${data.user.name} disconnected their ${data.ideType} IDE`)
            }
        })

        this.socket.on('files-synced', (data) => {
            const config = vscode.workspace.getConfiguration('collabRoom')
            const showNotifications = config.get<boolean>('showNotifications', true)
            
            if (showNotifications) {
                vscode.window.showInformationMessage(`${data.user.name} synced ${data.fileCount} files`)
            }
        })

        this.socket.on('team-command-executed', (data) => {
            const config = vscode.workspace.getConfiguration('collabRoom')
            const showNotifications = config.get<boolean>('showNotifications', true)
            
            if (showNotifications) {
                const status = data.success ? '✅' : '❌'
                vscode.window.showInformationMessage(`${status} ${data.user.name} ran: ${data.command}`)
            }
        })

        this.socket.on('team-deployment-started', (data) => {
            vscode.window.showInformationMessage(`🚀 ${data.user.name} started deploying to ${data.provider}`)
        })

        this.socket.on('team-deployment-success', (data) => {
            vscode.window.showInformationMessage(`✅ Deployment successful! URL: ${data.url}`)
        })

        this.socket.on('team-deployment-failed', (data) => {
            vscode.window.showErrorMessage(`❌ Deployment failed: ${data.error}`)
        })
    }

    showWebviewPanel(): void {
        const panel = vscode.window.createWebviewPanel(
            'collabRoom',
            'Collab Room',
            vscode.ViewColumn.Beside,
            {
                enableScripts: true,
                localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'resources')]
            }
        )

        panel.webview.html = this.getWebviewContent()
    }

    private getWebviewContent(): string {
        const roomName = this.currentRoom?.name || 'Not connected'
        const memberCount = this.currentRoom?.members.length || 0
        const projectName = this.currentProject?.name || 'No project'

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Collab Room</title>
    <style>
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
            padding: 20px;
            background: var(--vscode-editor-background);
            color: var(--vscode-editor-foreground);
        }
        .status-card {
            background: var(--vscode-editor-inactiveSelectionBackground);
            border: 1px solid var(--vscode-panel-border);
            border-radius: 8px;
            padding: 16px;
            margin-bottom: 16px;
        }
        .status-title {
            font-size: 18px;
            font-weight: 600;
            margin-bottom: 8px;
        }
        .status-info {
            font-size: 14px;
            opacity: 0.8;
        }
        .connected {
            color: var(--vscode-charts-green);
        }
        .disconnected {
            color: var(--vscode-charts-red);
        }
    </style>
</head>
<body>
    <div class="status-card">
        <div class="status-title">Connection Status</div>
        <div class="status-info ${this.connected ? 'connected' : 'disconnected'}">
            ${this.connected ? '🟢 Connected' : '🔴 Disconnected'}
        </div>
    </div>
    
    <div class="status-card">
        <div class="status-title">Current Room</div>
        <div class="status-info">${roomName} (${memberCount} members)</div>
    </div>
    
    <div class="status-card">
        <div class="status-title">Current Project</div>
        <div class="status-info">${projectName}</div>
    </div>
    
    <div class="status-card">
        <div class="status-title">Quick Actions</div>
        <div style="display: flex; gap: 8px; margin-top: 8px;">
            <button onclick="vscode.postMessage({command: 'sync'})">Sync Files</button>
            <button onclick="vscode.postMessage({command: 'deploy'})">Deploy</button>
        </div>
    </div>
</body>
</html>`
    }

    // Public getters
    isConnected(): boolean {
        return this.connected
    }

    getCurrentRoom(): Room | null {
        return this.currentRoom
    }

    getCurrentProject(): Project | null {
        return this.currentProject
    }

    getSocket(): Socket | null {
        return this.socket
    }

    getToken(): string | null {
        return this.token
    }

    getCurrentUser(): User | null {
        return this.currentUser
    }

    // Connection status management
    onConnectionStatusChanged(callback: () => void): void {
        this.connectionStatusCallbacks.push(callback)
    }

    private updateConnectionStatus(): void {
        vscode.commands.executeCommand('setContext', 'collabRoom.connected', this.connected)
        this.connectionStatusCallbacks.forEach(callback => callback())
    }
}

// Tree Data Providers
class TeamTreeDataProvider implements vscode.TreeDataProvider<User> {
    private _onDidChangeTreeData: vscode.EventEmitter<User | undefined | null | void> = new vscode.EventEmitter<User | undefined | null | void>()
    readonly onDidChangeTreeData: vscode.Event<User | undefined | null | void> = this._onDidChangeTreeData.event

    private members: User[] = []

    updateTeamMembers(members: User[]): void {
        this.members = members
        this._onDidChangeTreeData.fire(undefined)
    }

    getTreeItem(element: User): vscode.TreeItem {
        return new vscode.TreeItem(element.name, vscode.TreeItemCollapsibleState.None)
    }

    getChildren(element?: User): Thenable<User[]> {
        if (!element) {
            return Promise.resolve(this.members)
        }
        return Promise.resolve([])
    }
}

class ProjectTreeDataProvider implements vscode.TreeDataProvider<Project> {
    private _onDidChangeTreeData: vscode.EventEmitter<Project | undefined | null | void> = new vscode.EventEmitter<Project | undefined | null | void>()
    readonly onDidChangeTreeData: vscode.Event<Project | undefined | null | void> = this._onDidChangeTreeData.event

    private projects: Project[] = []

    updateProjects(projects: Project[]): void {
        this.projects = projects
        this._onDidChangeTreeData.fire(undefined)
    }

    getTreeItem(element: Project): vscode.TreeItem {
        const item = new vscode.TreeItem(element.name, vscode.TreeItemCollapsibleState.None)
        item.tooltip = element.description
        return item
    }

    getChildren(element?: Project): Thenable<Project[]> {
        if (!element) {
            return Promise.resolve(this.projects)
        }
        return Promise.resolve([])
    }
}

class DeploymentTreeDataProvider implements vscode.TreeDataProvider<any> {
    private _onDidChangeTreeData: vscode.EventEmitter<any | undefined | null | void> = new vscode.EventEmitter<any | undefined | null | void>()
    readonly onDidChangeTreeData: vscode.Event<any | undefined | null | void> = this._onDidChangeTreeData.event

    private deployments: any[] = []

    updateDeployments(deployments: any[]): void {
        this.deployments = deployments
        this._onDidChangeTreeData.fire(undefined)
    }

    getTreeItem(element: any): vscode.TreeItem {
        const item = new vscode.TreeItem(element.provider, vscode.TreeItemCollapsibleState.None)
        item.tooltip = element.url
        return item
    }

    getChildren(element?: any): Thenable<any[]> {
        if (!element) {
            return Promise.resolve(this.deployments)
        }
        return Promise.resolve([])
    }
}