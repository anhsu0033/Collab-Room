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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CollabRoomProvider = void 0;
const vscode = __importStar(require("vscode"));
const socket_io_client_1 = require("socket.io-client");
const axios_1 = __importDefault(require("axios"));
class CollabRoomProvider {
    constructor(context) {
        this.socket = null;
        this.connected = false;
        this.currentUser = null;
        this.currentRoom = null;
        this.currentProject = null;
        this.token = null;
        this.connectionStatusCallbacks = [];
        this.context = context;
        this.teamProvider = new TeamTreeDataProvider();
        this.projectProvider = new ProjectTreeDataProvider();
        this.deploymentProvider = new DeploymentTreeDataProvider();
    }
    async connect() {
        const config = vscode.workspace.getConfiguration('collabRoom');
        const serverUrl = config.get('serverUrl', 'http://localhost:5000');
        // Get authentication token
        this.token = await this.getAuthToken();
        if (!this.token) {
            return;
        }
        try {
            // Connect to the IDE namespace
            this.socket = (0, socket_io_client_1.io)(`${serverUrl}/ide`, {
                auth: {
                    token: this.token
                }
            });
            this.socket.on('connect', () => {
                console.log('Connected to Collab Room IDE bridge');
                this.connected = true;
                this.updateConnectionStatus();
                vscode.window.showInformationMessage('Connected to Collab Room!');
            });
            this.socket.on('disconnect', () => {
                console.log('Disconnected from Collab Room');
                this.connected = false;
                this.updateConnectionStatus();
                vscode.window.showWarningMessage('Disconnected from Collab Room');
            });
            this.socket.on('registration-error', (data) => {
                vscode.window.showErrorMessage(`Connection failed: ${data.message}`);
            });
            this.socket.on('ide-registered', (data) => {
                this.currentUser = data.user;
                vscode.window.showInformationMessage(`IDE registered for ${data.user.name}`);
            });
            // Listen for team events
            this.setupTeamEventHandlers();
        }
        catch (error) {
            vscode.window.showErrorMessage(`Failed to connect: ${error}`);
        }
    }
    async disconnect() {
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
        }
        this.connected = false;
        this.currentRoom = null;
        this.currentProject = null;
        this.updateConnectionStatus();
        // Clear saved session
        await this.context.globalState.update('collabRoom.token', undefined);
        await this.context.globalState.update('collabRoom.roomId', undefined);
    }
    async joinRoom(roomId) {
        if (!this.socket || !this.connected) {
            throw new Error('Not connected to Collab Room');
        }
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        if (!workspaceFolder) {
            throw new Error('No workspace folder open');
        }
        // Register IDE with the server
        this.socket.emit('register-ide', {
            token: this.token,
            ideType: 'vscode',
            version: vscode.version,
            workspacePath: workspaceFolder.uri.fsPath,
            roomId
        });
        // Save session
        await this.context.globalState.update('collabRoom.roomId', roomId);
        // Load room info
        await this.loadRoomInfo(roomId);
    }
    async restoreSession(token, roomId) {
        this.token = token;
        await this.connect();
        if (this.connected) {
            await this.joinRoom(roomId);
        }
    }
    async getAuthToken() {
        // Check if token exists in storage
        let token = this.context.globalState.get('collabRoom.token');
        if (!token) {
            // Prompt for login
            const action = await vscode.window.showInformationMessage('You need to authenticate with Collab Room', 'Login', 'Cancel');
            if (action === 'Login') {
                const newToken = await this.promptForLogin();
                if (newToken) {
                    token = newToken;
                    await this.context.globalState.update('collabRoom.token', token);
                }
            }
        }
        return token || null;
    }
    async promptForLogin() {
        const config = vscode.workspace.getConfiguration('collabRoom');
        const serverUrl = config.get('serverUrl', 'http://localhost:5000');
        // For simplicity, we'll use a basic username/password login
        // In production, you might want to use OAuth or open a browser
        const username = await vscode.window.showInputBox({
            prompt: 'Enter your username',
            placeHolder: 'username'
        });
        if (!username) {
            return null;
        }
        const password = await vscode.window.showInputBox({
            prompt: 'Enter your password',
            password: true
        });
        if (!password) {
            return null;
        }
        try {
            const response = await axios_1.default.post(`${serverUrl}/api/auth/login`, {
                username,
                password
            });
            return response.data.token;
        }
        catch (error) {
            vscode.window.showErrorMessage('Login failed. Please check your credentials.');
            return null;
        }
    }
    async loadRoomInfo(roomId) {
        const config = vscode.workspace.getConfiguration('collabRoom');
        const serverUrl = config.get('serverUrl', 'http://localhost:5000');
        try {
            const response = await axios_1.default.get(`${serverUrl}/api/rooms/${roomId}`, {
                headers: { Authorization: `Bearer ${this.token}` }
            });
            this.currentRoom = response.data.room;
            if (this.currentRoom) {
                this.teamProvider.updateTeamMembers(this.currentRoom.members);
            }
            // Load projects
            const projectsResponse = await axios_1.default.get(`${serverUrl}/api/rooms/${roomId}/projects`, {
                headers: { Authorization: `Bearer ${this.token}` }
            });
            this.projectProvider.updateProjects(projectsResponse.data.projects);
            if (projectsResponse.data.projects.length > 0) {
                this.currentProject = projectsResponse.data.projects[0];
            }
        }
        catch (error) {
            console.error('Failed to load room info:', error);
        }
    }
    setupTeamEventHandlers() {
        if (!this.socket)
            return;
        this.socket.on('ide-connected', (data) => {
            const config = vscode.workspace.getConfiguration('collabRoom');
            const showNotifications = config.get('showNotifications', true);
            if (showNotifications) {
                vscode.window.showInformationMessage(`${data.user.name} connected their ${data.ideType} IDE`);
            }
        });
        this.socket.on('ide-disconnected', (data) => {
            const config = vscode.workspace.getConfiguration('collabRoom');
            const showNotifications = config.get('showNotifications', true);
            if (showNotifications) {
                vscode.window.showInformationMessage(`${data.user.name} disconnected their ${data.ideType} IDE`);
            }
        });
        this.socket.on('files-synced', (data) => {
            const config = vscode.workspace.getConfiguration('collabRoom');
            const showNotifications = config.get('showNotifications', true);
            if (showNotifications) {
                vscode.window.showInformationMessage(`${data.user.name} synced ${data.fileCount} files`);
            }
        });
        this.socket.on('team-command-executed', (data) => {
            const config = vscode.workspace.getConfiguration('collabRoom');
            const showNotifications = config.get('showNotifications', true);
            if (showNotifications) {
                const status = data.success ? '✅' : '❌';
                vscode.window.showInformationMessage(`${status} ${data.user.name} ran: ${data.command}`);
            }
        });
        this.socket.on('team-deployment-started', (data) => {
            vscode.window.showInformationMessage(`🚀 ${data.user.name} started deploying to ${data.provider}`);
        });
        this.socket.on('team-deployment-success', (data) => {
            vscode.window.showInformationMessage(`✅ Deployment successful! URL: ${data.url}`);
        });
        this.socket.on('team-deployment-failed', (data) => {
            vscode.window.showErrorMessage(`❌ Deployment failed: ${data.error}`);
        });
    }
    showWebviewPanel() {
        const panel = vscode.window.createWebviewPanel('collabRoom', 'Collab Room', vscode.ViewColumn.Beside, {
            enableScripts: true,
            localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'resources')]
        });
        panel.webview.html = this.getWebviewContent();
    }
    getWebviewContent() {
        const roomName = this.currentRoom?.name || 'Not connected';
        const memberCount = this.currentRoom?.members.length || 0;
        const projectName = this.currentProject?.name || 'No project';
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
</html>`;
    }
    // Public getters
    isConnected() {
        return this.connected;
    }
    getCurrentRoom() {
        return this.currentRoom;
    }
    getCurrentProject() {
        return this.currentProject;
    }
    getSocket() {
        return this.socket;
    }
    getToken() {
        return this.token;
    }
    getCurrentUser() {
        return this.currentUser;
    }
    // Connection status management
    onConnectionStatusChanged(callback) {
        this.connectionStatusCallbacks.push(callback);
    }
    updateConnectionStatus() {
        vscode.commands.executeCommand('setContext', 'collabRoom.connected', this.connected);
        this.connectionStatusCallbacks.forEach(callback => callback());
    }
}
exports.CollabRoomProvider = CollabRoomProvider;
// Tree Data Providers
class TeamTreeDataProvider {
    constructor() {
        this._onDidChangeTreeData = new vscode.EventEmitter();
        this.onDidChangeTreeData = this._onDidChangeTreeData.event;
        this.members = [];
    }
    updateTeamMembers(members) {
        this.members = members;
        this._onDidChangeTreeData.fire(undefined);
    }
    getTreeItem(element) {
        return new vscode.TreeItem(element.name, vscode.TreeItemCollapsibleState.None);
    }
    getChildren(element) {
        if (!element) {
            return Promise.resolve(this.members);
        }
        return Promise.resolve([]);
    }
}
class ProjectTreeDataProvider {
    constructor() {
        this._onDidChangeTreeData = new vscode.EventEmitter();
        this.onDidChangeTreeData = this._onDidChangeTreeData.event;
        this.projects = [];
    }
    updateProjects(projects) {
        this.projects = projects;
        this._onDidChangeTreeData.fire(undefined);
    }
    getTreeItem(element) {
        const item = new vscode.TreeItem(element.name, vscode.TreeItemCollapsibleState.None);
        item.tooltip = element.description;
        return item;
    }
    getChildren(element) {
        if (!element) {
            return Promise.resolve(this.projects);
        }
        return Promise.resolve([]);
    }
}
class DeploymentTreeDataProvider {
    constructor() {
        this._onDidChangeTreeData = new vscode.EventEmitter();
        this.onDidChangeTreeData = this._onDidChangeTreeData.event;
        this.deployments = [];
    }
    updateDeployments(deployments) {
        this.deployments = deployments;
        this._onDidChangeTreeData.fire(undefined);
    }
    getTreeItem(element) {
        const item = new vscode.TreeItem(element.provider, vscode.TreeItemCollapsibleState.None);
        item.tooltip = element.url;
        return item;
    }
    getChildren(element) {
        if (!element) {
            return Promise.resolve(this.deployments);
        }
        return Promise.resolve([]);
    }
}
//# sourceMappingURL=collabRoomProvider.js.map