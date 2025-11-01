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
exports.GitIntegration = void 0;
const vscode = __importStar(require("vscode"));
class GitIntegration {
    constructor(context, provider) {
        this.context = context;
        this.provider = provider;
    }
    async gitStatus() {
        if (!this.provider.isConnected() || !this.provider.getCurrentProject()) {
            vscode.window.showErrorMessage('Not connected or no project selected');
            return;
        }
        const socket = this.provider.getSocket();
        const token = this.provider.getToken();
        const project = this.provider.getCurrentProject();
        const room = this.provider.getCurrentRoom();
        if (!socket || !token) {
            vscode.window.showErrorMessage('No socket connection or authentication token');
            return;
        }
        socket.emit('git-operation', {
            token,
            roomId: room.id,
            projectId: project.id,
            operation: 'status'
        });
        socket.once('git-result', (data) => {
            if (data.success) {
                this.showGitOutput('Git Status', data.stdout);
            }
            else {
                vscode.window.showErrorMessage(`Git status failed: ${data.stderr}`);
            }
        });
        socket.once('git-error', (error) => {
            vscode.window.showErrorMessage(`Git operation failed: ${error.message}`);
        });
    }
    async gitCommit(message) {
        if (!this.provider.isConnected() || !this.provider.getCurrentProject()) {
            vscode.window.showErrorMessage('Not connected or no project selected');
            return;
        }
        const socket = this.provider.getSocket();
        const token = this.provider.getToken();
        const project = this.provider.getCurrentProject();
        const room = this.provider.getCurrentRoom();
        if (!socket || !token) {
            vscode.window.showErrorMessage('No socket connection or authentication token');
            return;
        }
        // First add all changes
        socket.emit('git-operation', {
            token,
            roomId: room.id,
            projectId: project.id,
            operation: 'add',
            params: { files: ['.'] }
        });
        socket.once('git-result', (addResult) => {
            if (addResult.success) {
                // Now commit
                socket.emit('git-operation', {
                    token,
                    roomId: room.id,
                    projectId: project.id,
                    operation: 'commit',
                    params: { message }
                });
                socket.once('git-result', (commitResult) => {
                    if (commitResult.success) {
                        vscode.window.showInformationMessage(`✅ Committed successfully: ${message}`);
                        this.showGitOutput('Git Commit', commitResult.stdout);
                    }
                    else {
                        vscode.window.showErrorMessage(`Git commit failed: ${commitResult.stderr}`);
                    }
                });
            }
            else {
                vscode.window.showErrorMessage(`Git add failed: ${addResult.stderr}`);
            }
        });
        socket.once('git-error', (error) => {
            vscode.window.showErrorMessage(`Git operation failed: ${error.message}`);
        });
    }
    async gitPush() {
        if (!this.provider.isConnected() || !this.provider.getCurrentProject()) {
            vscode.window.showErrorMessage('Not connected or no project selected');
            return;
        }
        const socket = this.provider.getSocket();
        const token = this.provider.getToken();
        const project = this.provider.getCurrentProject();
        const room = this.provider.getCurrentRoom();
        if (!socket || !token) {
            vscode.window.showErrorMessage('No socket connection or authentication token');
            return;
        }
        // Show progress
        vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Pushing to remote...',
            cancellable: false
        }, async (progress) => {
            return new Promise((resolve, reject) => {
                socket.emit('git-operation', {
                    token,
                    roomId: room.id,
                    projectId: project.id,
                    operation: 'push'
                });
                socket.once('git-result', (data) => {
                    if (data.success) {
                        vscode.window.showInformationMessage('✅ Pushed to remote successfully');
                        this.showGitOutput('Git Push', data.stdout);
                        resolve();
                    }
                    else {
                        vscode.window.showErrorMessage(`Git push failed: ${data.stderr}`);
                        reject(new Error(data.stderr));
                    }
                });
                socket.once('git-error', (error) => {
                    vscode.window.showErrorMessage(`Git push failed: ${error.message}`);
                    reject(new Error(error.message));
                });
            });
        });
    }
    async gitPull() {
        if (!this.provider.isConnected() || !this.provider.getCurrentProject()) {
            vscode.window.showErrorMessage('Not connected or no project selected');
            return;
        }
        const socket = this.provider.getSocket();
        const token = this.provider.getToken();
        const project = this.provider.getCurrentProject();
        const room = this.provider.getCurrentRoom();
        if (!socket || !token) {
            vscode.window.showErrorMessage('No socket connection or authentication token');
            return;
        }
        // Show progress
        vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Pulling from remote...',
            cancellable: false
        }, async (progress) => {
            return new Promise((resolve, reject) => {
                socket.emit('git-operation', {
                    token,
                    roomId: room.id,
                    projectId: project.id,
                    operation: 'pull'
                });
                socket.once('git-result', (data) => {
                    if (data.success) {
                        vscode.window.showInformationMessage('✅ Pulled from remote successfully');
                        this.showGitOutput('Git Pull', data.stdout);
                        // Refresh the workspace
                        vscode.commands.executeCommand('workbench.action.reloadWindow');
                        resolve();
                    }
                    else {
                        vscode.window.showErrorMessage(`Git pull failed: ${data.stderr}`);
                        reject(new Error(data.stderr));
                    }
                });
                socket.once('git-error', (error) => {
                    vscode.window.showErrorMessage(`Git pull failed: ${error.message}`);
                    reject(new Error(error.message));
                });
            });
        });
    }
    async showBranches() {
        if (!this.provider.isConnected() || !this.provider.getCurrentProject()) {
            vscode.window.showErrorMessage('Not connected or no project selected');
            return;
        }
        const socket = this.provider.getSocket();
        const token = this.provider.getToken();
        const project = this.provider.getCurrentProject();
        const room = this.provider.getCurrentRoom();
        if (!socket || !token) {
            vscode.window.showErrorMessage('No socket connection or authentication token');
            return;
        }
        socket.emit('git-operation', {
            token,
            roomId: room.id,
            projectId: project.id,
            operation: 'branch'
        });
        socket.once('git-result', (data) => {
            if (data.success) {
                this.showGitOutput('Git Branches', data.stdout);
            }
            else {
                vscode.window.showErrorMessage(`Failed to get branches: ${data.stderr}`);
            }
        });
        socket.once('git-error', (error) => {
            vscode.window.showErrorMessage(`Git operation failed: ${error.message}`);
        });
    }
    async collaborativeCommit() {
        const message = await vscode.window.showInputBox({
            prompt: 'Enter commit message for collaborative commit',
            placeHolder: 'feat: collaborative changes',
            validateInput: (value) => {
                if (!value || value.trim().length === 0) {
                    return 'Commit message cannot be empty';
                }
                if (value.length > 100) {
                    return 'Commit message should be under 100 characters';
                }
                return null;
            }
        });
        if (message) {
            // Ask team members for approval
            const approvalResult = await vscode.window.showWarningMessage(`This will create a collaborative commit with message: "${message}". Continue?`, 'Yes, Commit', 'Cancel');
            if (approvalResult === 'Yes, Commit') {
                await this.gitCommit(`[Collaborative] ${message}`);
                // Notify team
                const socket = this.provider.getSocket();
                const room = this.provider.getCurrentRoom();
                if (socket && room) {
                    socket.emit('team-notification', {
                        roomId: room.id,
                        type: 'collaborative-commit',
                        message: `Created collaborative commit: ${message}`,
                        user: this.provider.getCurrentUser()
                    });
                }
            }
        }
    }
    async initializeGitRepo() {
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        if (!workspaceFolder) {
            vscode.window.showErrorMessage('No workspace folder open');
            return;
        }
        const terminal = vscode.window.createTerminal('Git Init');
        terminal.sendText('git init');
        terminal.sendText('git add .');
        terminal.sendText('git commit -m "Initial commit from Collab Room"');
        terminal.show();
        vscode.window.showInformationMessage('Git repository initialized. You can now set up a remote repository.');
    }
    async setupRemoteRepository() {
        const remoteUrl = await vscode.window.showInputBox({
            prompt: 'Enter remote repository URL',
            placeHolder: 'https://github.com/username/repository.git',
            validateInput: (value) => {
                if (!value) {
                    return 'Remote URL is required';
                }
                if (!value.includes('git') && !value.includes('github') && !value.includes('gitlab')) {
                    return 'Please enter a valid git repository URL';
                }
                return null;
            }
        });
        if (remoteUrl) {
            const terminal = vscode.window.createTerminal('Git Remote');
            terminal.sendText(`git remote add origin ${remoteUrl}`);
            terminal.sendText('git branch -M main');
            terminal.sendText('git push -u origin main');
            terminal.show();
            vscode.window.showInformationMessage('Remote repository configured. Check the terminal for status.');
        }
    }
    showGitOutput(title, output) {
        vscode.workspace.openTextDocument({
            content: output,
            language: 'plaintext'
        }).then(doc => {
            vscode.window.showTextDocument(doc, {
                viewColumn: vscode.ViewColumn.Beside,
                preserveFocus: true
            });
        });
    }
    getCurrentUser() {
        // This should return the current user info from the provider
        return {
            id: 'current-user',
            name: 'Current User',
            avatar: null
        };
    }
    dispose() {
        // Cleanup if needed
    }
}
exports.GitIntegration = GitIntegration;
//# sourceMappingURL=gitIntegration.js.map