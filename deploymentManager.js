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
exports.DeploymentManager = void 0;
const vscode = __importStar(require("vscode"));
class DeploymentManager {
    constructor(context, provider) {
        this.activeDeployments = new Map();
        this.context = context;
        this.provider = provider;
    }
    async startDeployment() {
        if (!this.provider.isConnected() || !this.provider.getCurrentProject()) {
            throw new Error('Not connected or no project selected');
        }
        const config = await this.getDeploymentConfig();
        if (!config) {
            return; // User cancelled
        }
        const socket = this.provider.getSocket();
        const token = this.provider.getToken();
        const project = this.provider.getCurrentProject();
        const room = this.provider.getCurrentRoom();
        if (!socket || !token) {
            throw new Error('No socket connection or authentication token');
        }
        const deploymentId = `deploy_${Date.now()}`;
        // Show deployment progress
        const progress = vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: `Deploying to ${config.provider}`,
            cancellable: true
        }, async (progressReporter, cancellationToken) => {
            return new Promise((resolve, reject) => {
                let currentProgress = 0;
                // Listen for deployment events
                const handleDeploymentStarted = (data) => {
                    if (data.deploymentId !== deploymentId)
                        return;
                    progressReporter.report({ increment: 10, message: 'Deployment started...' });
                    currentProgress = 10;
                };
                const handleDeploymentProgress = (data) => {
                    if (data.deploymentId !== deploymentId)
                        return;
                    const increment = data.progress - currentProgress;
                    progressReporter.report({
                        increment: Math.max(0, increment),
                        message: data.message
                    });
                    currentProgress = data.progress;
                };
                const handleDeploymentSuccess = (data) => {
                    if (data.deploymentId !== deploymentId)
                        return;
                    this.cleanup(deploymentId, socket);
                    progressReporter.report({ increment: 100 - currentProgress, message: 'Deployment successful!' });
                    vscode.window.showInformationMessage(`🚀 Deployment successful!`, 'Open URL').then(selection => {
                        if (selection === 'Open URL' && data.url) {
                            vscode.env.openExternal(vscode.Uri.parse(data.url));
                        }
                    });
                    resolve();
                };
                const handleDeploymentFailed = (data) => {
                    if (data.deploymentId !== deploymentId)
                        return;
                    this.cleanup(deploymentId, socket);
                    vscode.window.showErrorMessage(`❌ Deployment failed: ${data.error}`, 'View Logs').then(selection => {
                        if (selection === 'View Logs') {
                            this.showDeploymentLogs(deploymentId);
                        }
                    });
                    reject(new Error(data.error));
                };
                const handleDeploymentError = (data) => {
                    if (data.deploymentId !== deploymentId)
                        return;
                    this.cleanup(deploymentId, socket);
                    reject(new Error(data.message));
                };
                // Register event handlers
                socket.on('deployment-started', handleDeploymentStarted);
                socket.on('deployment-progress', handleDeploymentProgress);
                socket.on('team-deployment-success', handleDeploymentSuccess);
                socket.on('team-deployment-failed', handleDeploymentFailed);
                socket.on('deployment-error', handleDeploymentError);
                // Handle cancellation
                cancellationToken.onCancellationRequested(() => {
                    socket.emit('cancel-deployment', {
                        token,
                        deploymentId,
                        roomId: room.id
                    });
                    this.cleanup(deploymentId, socket);
                    reject(new Error('Deployment cancelled'));
                });
                // Start deployment
                socket.emit('start-deployment', {
                    token,
                    roomId: room.id,
                    projectId: project.id,
                    config,
                    deploymentId
                });
                this.activeDeployments.set(deploymentId, {
                    config,
                    startTime: new Date(),
                    status: 'starting'
                });
            });
        });
        try {
            await progress;
        }
        catch (error) {
            throw error;
        }
    }
    async getDeploymentHistory() {
        if (!this.provider.isConnected() || !this.provider.getCurrentProject()) {
            vscode.window.showErrorMessage('Not connected or no project selected');
            return;
        }
        const socket = this.provider.getSocket();
        const token = this.provider.getToken();
        const project = this.provider.getCurrentProject();
        if (!socket || !token) {
            vscode.window.showErrorMessage('No socket connection or authentication token');
            return;
        }
        socket.emit('get-deployment-history', {
            token,
            projectId: project.id,
            limit: 10
        });
        socket.once('deployment-history', (data) => {
            this.showDeploymentHistoryPanel(data.deployments);
        });
        socket.once('deployment-error', (error) => {
            vscode.window.showErrorMessage(`Failed to get deployment history: ${error.message}`);
        });
    }
    async getDeploymentConfig() {
        // Get saved config or defaults
        const savedConfig = this.context.workspaceState.get('deploymentConfig');
        const provider = await vscode.window.showQuickPick([
            { label: 'Vercel', value: 'vercel', description: 'Deploy to Vercel with automatic builds' },
            { label: 'Netlify', value: 'netlify', description: 'Deploy to Netlify with continuous deployment' },
            { label: 'Docker', value: 'docker', description: 'Build and deploy as Docker container' },
            { label: 'GitHub Pages', value: 'github-pages', description: 'Deploy to GitHub Pages (static sites)' }
        ], {
            placeHolder: 'Select deployment provider',
            canPickMany: false
        });
        if (!provider) {
            return null;
        }
        const buildCommand = await vscode.window.showInputBox({
            prompt: 'Enter build command (optional)',
            placeHolder: 'npm run build',
            value: savedConfig?.buildCommand || 'npm run build'
        });
        const outputDirectory = await vscode.window.showInputBox({
            prompt: 'Enter output directory (optional)',
            placeHolder: 'dist',
            value: savedConfig?.outputDirectory || 'dist'
        });
        // Get environment variables
        const envVarsInput = await vscode.window.showInputBox({
            prompt: 'Enter environment variables (optional, format: KEY=value, one per line)',
            placeHolder: 'NODE_ENV=production\nAPI_URL=https://api.example.com',
            value: savedConfig?.environmentVariables ?
                Object.entries(savedConfig.environmentVariables)
                    .map(([k, v]) => `${k}=${v}`)
                    .join('\n') : ''
        });
        const environmentVariables = {};
        if (envVarsInput) {
            envVarsInput.split('\n').forEach(line => {
                const [key, ...valueParts] = line.split('=');
                if (key && valueParts.length > 0) {
                    environmentVariables[key.trim()] = valueParts.join('=').trim();
                }
            });
        }
        const config = {
            provider: provider.value,
            buildCommand: buildCommand || undefined,
            outputDirectory: outputDirectory || undefined,
            environmentVariables: Object.keys(environmentVariables).length > 0 ? environmentVariables : undefined
        };
        // Save config for next time
        await this.context.workspaceState.update('deploymentConfig', config);
        return config;
    }
    showDeploymentLogs(deploymentId) {
        const deployment = this.activeDeployments.get(deploymentId);
        if (!deployment) {
            vscode.window.showErrorMessage('Deployment logs not found');
            return;
        }
        // Create and show logs in a new document
        vscode.workspace.openTextDocument({
            content: deployment.logs?.join('\n') || 'No logs available',
            language: 'log'
        }).then(doc => {
            vscode.window.showTextDocument(doc);
        });
    }
    showDeploymentHistoryPanel(deployments) {
        const panel = vscode.window.createWebviewPanel('deploymentHistory', 'Deployment History', vscode.ViewColumn.Beside, {
            enableScripts: true
        });
        panel.webview.html = this.getDeploymentHistoryHtml(deployments);
    }
    getDeploymentHistoryHtml(deployments) {
        const deploymentsHtml = deployments.map(deployment => `
            <div class="deployment-item ${deployment.status.toLowerCase()}">
                <div class="deployment-header">
                    <strong>${deployment.provider}</strong>
                    <span class="status status-${deployment.status.toLowerCase()}">${deployment.status}</span>
                </div>
                <div class="deployment-info">
                    <div>By: ${deployment.user.name}</div>
                    <div>Started: ${new Date(deployment.createdAt).toLocaleString()}</div>
                    ${deployment.endedAt ? `<div>Ended: ${new Date(deployment.endedAt).toLocaleString()}</div>` : ''}
                    ${deployment.url ? `<div><a href="${deployment.url}" target="_blank">View Deployment</a></div>` : ''}
                </div>
                ${deployment.error ? `<div class="error">Error: ${deployment.error}</div>` : ''}
            </div>
        `).join('');
        return `<!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Deployment History</title>
            <style>
                body { 
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; 
                    padding: 20px;
                    background: var(--vscode-editor-background);
                    color: var(--vscode-editor-foreground);
                }
                .deployment-item {
                    border: 1px solid var(--vscode-panel-border);
                    border-radius: 8px;
                    margin-bottom: 16px;
                    padding: 16px;
                }
                .deployment-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 8px;
                }
                .status {
                    padding: 4px 8px;
                    border-radius: 4px;
                    font-size: 12px;
                    font-weight: bold;
                }
                .status-success { background-color: #28a745; color: white; }
                .status-failed { background-color: #dc3545; color: white; }
                .status-pending { background-color: #ffc107; color: black; }
                .status-building { background-color: #007bff; color: white; }
                .deployment-info div { margin-bottom: 4px; }
                .error { color: #dc3545; margin-top: 8px; font-style: italic; }
                a { color: var(--vscode-textLink-foreground); }
            </style>
        </head>
        <body>
            <h1>Deployment History</h1>
            ${deploymentsHtml || '<p>No deployments found</p>'}
        </body>
        </html>`;
    }
    cleanup(deploymentId, socket) {
        this.activeDeployments.delete(deploymentId);
        socket.off('deployment-started');
        socket.off('deployment-progress');
        socket.off('team-deployment-success');
        socket.off('team-deployment-failed');
        socket.off('deployment-error');
    }
    dispose() {
        this.activeDeployments.clear();
    }
}
exports.DeploymentManager = DeploymentManager;
//# sourceMappingURL=deploymentManager.js.map