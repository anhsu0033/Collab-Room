import * as vscode from 'vscode'
import { CollabRoomProvider } from './collabRoomProvider'

export class CommandRunner {
    private context: vscode.ExtensionContext
    private provider: CollabRoomProvider
    private activeCommands: Map<string, boolean> = new Map()

    constructor(context: vscode.ExtensionContext, provider: CollabRoomProvider) {
        this.context = context
        this.provider = provider
    }

    async executeCommand(command: string): Promise<void> {
        if (!this.provider.isConnected() || !this.provider.getCurrentProject()) {
            throw new Error('Not connected or no project selected')
        }

        const socket = this.provider.getSocket()
        const token = this.provider.getToken()
        const project = this.provider.getCurrentProject()!
        const room = this.provider.getCurrentRoom()!

        if (!socket || !token) {
            throw new Error('No socket connection or authentication token')
        }

        const workspaceFolder = vscode.workspace.workspaceFolders?.[0]
        if (!workspaceFolder) {
            throw new Error('No workspace folder open')
        }

        const commandId = `${Date.now()}_${Math.random()}`
        this.activeCommands.set(commandId, true)

        try {
            // Show terminal output
            const terminal = vscode.window.createTerminal(`Collab Room: ${command}`)
            terminal.show()

            socket.emit('execute-command', {
                token,
                roomId: room.id,
                projectId: project.id,
                command,
                workingDirectory: workspaceFolder.uri.fsPath
            })

            return new Promise((resolve, reject) => {
                const timeout = setTimeout(() => {
                    this.cleanup(commandId, socket)
                    reject(new Error('Command execution timeout'))
                }, 300000) // 5 minute timeout

                const handleCommandStarted = (data: any) => {
                    terminal.sendText(`🚀 Starting command: ${data.command}`)
                    terminal.sendText(`📁 Working directory: ${data.cwd || workspaceFolder.uri.fsPath}`)
                    terminal.sendText('─'.repeat(50))
                }

                const handleCommandCompleted = (data: any) => {
                    clearTimeout(timeout)
                    this.cleanup(commandId, socket)

                    terminal.sendText('─'.repeat(50))
                    if (data.success) {
                        terminal.sendText(`✅ Command completed successfully`)
                        if (data.stdout) {
                            terminal.sendText('📤 Output:')
                            terminal.sendText(data.stdout)
                        }
                    } else {
                        terminal.sendText(`❌ Command failed`)
                        if (data.stderr) {
                            terminal.sendText('🚫 Error:')
                            terminal.sendText(data.stderr)
                        }
                    }

                    if (data.success) {
                        resolve(void 0)
                    } else {
                        reject(new Error(data.stderr || 'Command failed'))
                    }
                }

                const handleCommandError = (data: any) => {
                    clearTimeout(timeout)
                    this.cleanup(commandId, socket)
                    
                    terminal.sendText(`❌ Command error: ${data.message}`)
                    reject(new Error(data.message))
                }

                // Listen for command events
                socket.on('command-started', handleCommandStarted)
                socket.on('command-completed', handleCommandCompleted)
                socket.on('command-error', handleCommandError)

                // Store cleanup function
                this.activeCommands.set(commandId, true)
            })

        } catch (error) {
            this.activeCommands.delete(commandId)
            throw error
        }
    }

    async runCustomCommand(): Promise<void> {
        const command = await vscode.window.showInputBox({
            prompt: 'Enter command to execute across the team',
            placeHolder: 'npm run build',
            validateInput: (value) => {
                if (!value || value.trim().length === 0) {
                    return 'Command cannot be empty'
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
                ]
                
                if (dangerousPatterns.some(pattern => pattern.test(value))) {
                    return 'This command appears to be potentially dangerous and is not allowed'
                }
                
                return null
            }
        })

        if (command) {
            await this.executeCommand(command.trim())
        }
    }

    async showCommandHistory(): Promise<void> {
        // This would show a list of recent commands executed by the team
        // For now, we'll show a simple message
        vscode.window.showInformationMessage('Command history feature coming soon!')
    }

    private cleanup(commandId: string, socket: any): void {
        this.activeCommands.delete(commandId)
        socket.off('command-started')
        socket.off('command-completed') 
        socket.off('command-error')
    }

    dispose(): void {
        // Clean up any active commands
        this.activeCommands.clear()
    }
}