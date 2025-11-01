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
exports.CommandRunner = void 0;
const vscode = __importStar(require("vscode"));
class CommandRunner {
    constructor(context, provider) {
        this.activeCommands = new Map();
        this.context = context;
        this.provider = provider;
    }
    async executeCommand(command) {
        if (!this.provider.isConnected() || !this.provider.getCurrentProject()) {
            throw new Error('Not connected or no project selected');
        }
        const socket = this.provider.getSocket();
        const token = this.provider.getToken();
        const project = this.provider.getCurrentProject();
        const room = this.provider.getCurrentRoom();
        if (!socket || !token) {
            throw new Error('No socket connection or authentication token');
        }
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        if (!workspaceFolder) {
            throw new Error('No workspace folder open');
        }
        const commandId = `${Date.now()}_${Math.random()}`;
        this.activeCommands.set(commandId, true);
        try {
            // Show terminal output
            const terminal = vscode.window.createTerminal(`Collab Room: ${command}`);
            terminal.show();
            socket.emit('execute-command', {
                token,
                roomId: room.id,
                projectId: project.id,
                command,
                workingDirectory: workspaceFolder.uri.fsPath
            });
            return new Promise((resolve, reject) => {
                const timeout = setTimeout(() => {
                    this.cleanup(commandId, socket);
                    reject(new Error('Command execution timeout'));
                }, 300000); // 5 minute timeout
                const handleCommandStarted = (data) => {
                    terminal.sendText(`🚀 Starting command: ${data.command}`);
                    terminal.sendText(`📁 Working directory: ${data.cwd || workspaceFolder.uri.fsPath}`);
                    terminal.sendText('─'.repeat(50));
                };
                const handleCommandCompleted = (data) => {
                    clearTimeout(timeout);
                    this.cleanup(commandId, socket);
                    terminal.sendText('─'.repeat(50));
                    if (data.success) {
                        terminal.sendText(`✅ Command completed successfully`);
                        if (data.stdout) {
                            terminal.sendText('📤 Output:');
                            terminal.sendText(data.stdout);
                        }
                    }
                    else {
                        terminal.sendText(`❌ Command failed`);
                        if (data.stderr) {
                            terminal.sendText('🚫 Error:');
                            terminal.sendText(data.stderr);
                        }
                    }
                    if (data.success) {
                        resolve(void 0);
                    }
                    else {
                        reject(new Error(data.stderr || 'Command failed'));
                    }
                };
                const handleCommandError = (data) => {
                    clearTimeout(timeout);
                    this.cleanup(commandId, socket);
                    terminal.sendText(`❌ Command error: ${data.message}`);
                    reject(new Error(data.message));
                };
                // Listen for command events
                socket.on('command-started', handleCommandStarted);
                socket.on('command-completed', handleCommandCompleted);
                socket.on('command-error', handleCommandError);
                // Store cleanup function
                this.activeCommands.set(commandId, true);
            });
        }
        catch (error) {
            this.activeCommands.delete(commandId);
            throw error;
        }
    }
    async runCustomCommand() {
        const command = await vscode.window.showInputBox({
            prompt: 'Enter command to execute across the team',
            placeHolder: 'npm run build',
            validateInput: (value) => {
                if (!value || value.trim().length === 0) {
                    return 'Command cannot be empty';
                }
                // Basic safety check - could be enhanced
                const dangerousPatterns = [
                    /rm\s+-rf/,
                    /del\s+\/[sf]/i,
                    /format\s+[a-z]:/i,
                    /shutdown/i,
                    /reboot/i,
                    /sudo/,
                    /passwd/,
                    /chmod\s+777/,
                    />.*\/dev/,
                    /dd\s+if=/
                ];
                if (dangerousPatterns.some(pattern => pattern.test(value))) {
                    return 'This command appears to be potentially dangerous and is not allowed';
                }
                return null;
            }
        });
        if (command) {
            await this.executeCommand(command.trim());
        }
    }
    async showCommandHistory() {
        // This would show a list of recent commands executed by the team
        // For now, we'll show a simple message
        vscode.window.showInformationMessage('Command history feature coming soon!');
    }
    cleanup(commandId, socket) {
        this.activeCommands.delete(commandId);
        socket.off('command-started');
        socket.off('command-completed');
        socket.off('command-error');
    }
    dispose() {
        // Clean up any active commands
        this.activeCommands.clear();
    }
}
exports.CommandRunner = CommandRunner;
//# sourceMappingURL=commandRunner.js.map