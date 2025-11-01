import * as vscode from 'vscode'
import * as fs from 'fs'
import * as path from 'path'
import { CollabRoomProvider } from './collabRoomProvider'

export class FileSync {
    private context: vscode.ExtensionContext
    private provider: CollabRoomProvider
    private syncQueue: Map<string, NodeJS.Timeout> = new Map()
    private lastSyncTime = 0

    constructor(context: vscode.ExtensionContext, provider: CollabRoomProvider) {
        this.context = context
        this.provider = provider
    }

    async syncFiles(workspacePath: string): Promise<void> {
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

        try {
            const files = await this.scanWorkspaceFiles(workspacePath)
            
            socket.emit('sync-files', {
                token,
                roomId: room.id,
                projectId: project.id,
                files
            })

            // Listen for sync completion
            return new Promise((resolve, reject) => {
                const timeout = setTimeout(() => {
                    socket.off('sync-complete')
                    socket.off('sync-error')
                    reject(new Error('Sync timeout'))
                }, 30000)

                socket.once('sync-complete', (data) => {
                    clearTimeout(timeout)
                    socket.off('sync-error')
                    
                    const successCount = data.results.filter((r: any) => r.status === 'created' || r.status === 'updated').length
                    const errorCount = data.results.filter((r: any) => r.status === 'error').length
                    
                    vscode.window.showInformationMessage(
                        `Sync complete: ${successCount} files synced${errorCount > 0 ? `, ${errorCount} errors` : ''}`
                    )
                    
                    resolve(void 0)
                })

                socket.once('sync-error', (error) => {
                    clearTimeout(timeout)
                    socket.off('sync-complete')
                    reject(new Error(error.message))
                })
            })
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to sync files: ${error}`)
            throw error
        }
    }

    async pullFiles(): Promise<void> {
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

        socket.emit('pull-files', {
            token,
            roomId: room.id,
            projectId: project.id,
            lastSync: this.lastSyncTime
        })

        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                socket.off('files-pulled')
                socket.off('pull-error')
                reject(new Error('Pull timeout'))
            }, 30000)

            socket.once('files-pulled', async (data) => {
                clearTimeout(timeout)
                socket.off('pull-error')

                try {
                    await this.writeFilesToWorkspace(workspaceFolder.uri.fsPath, data.files)
                    this.lastSyncTime = Date.now()
                    
                    vscode.window.showInformationMessage(`Pulled ${data.files.length} files`)
                    resolve(void 0)
                } catch (error) {
                    reject(error)
                }
            })

            socket.once('pull-error', (error) => {
                clearTimeout(timeout)
                socket.off('files-pulled')
                reject(new Error(error.message))
            })
        })
    }

    handleFileChange(uri: vscode.Uri, changeType: 'created' | 'changed' | 'deleted'): void {
        if (!this.provider.isConnected()) {
            return
        }

        const config = vscode.workspace.getConfiguration('collabRoom')
        const autoSync = config.get<boolean>('autoSync', true)
        
        if (!autoSync) {
            return
        }

        const filePath = uri.fsPath
        
        // Debounce file changes
        const existingTimeout = this.syncQueue.get(filePath)
        if (existingTimeout) {
            clearTimeout(existingTimeout)
        }

        const syncInterval = config.get<number>('syncInterval', 5000)
        const timeout = setTimeout(async () => {
            this.syncQueue.delete(filePath)
            
            try {
                if (changeType === 'deleted') {
                    await this.handleFileDelete(uri)
                } else {
                    await this.handleFileUpdate(uri)
                }
            } catch (error) {
                console.error(`Failed to sync file ${filePath}:`, error)
            }
        }, syncInterval)

        this.syncQueue.set(filePath, timeout)
    }

    private async scanWorkspaceFiles(workspacePath: string): Promise<Array<{
        relativePath: string
        content: string
        lastModified: number
    }>> {
        const files: Array<{
            relativePath: string
            content: string
            lastModified: number
        }> = []

        const scanDirectory = async (dir: string, basePath: string = ''): Promise<void> => {
            const entries = await fs.promises.readdir(dir, { withFileTypes: true })
            
            for (const entry of entries) {
                const fullPath = path.join(dir, entry.name)
                const relativePath = path.join(basePath, entry.name).replace(/\\/g, '/')
                
                // Skip ignored files and directories
                if (this.shouldIgnoreFile(relativePath)) {
                    continue
                }

                if (entry.isDirectory()) {
                    await scanDirectory(fullPath, relativePath)
                } else if (entry.isFile()) {
                    try {
                        const stats = await fs.promises.stat(fullPath)
                        const content = await fs.promises.readFile(fullPath, 'utf-8')
                        
                        files.push({
                            relativePath: '/' + relativePath,
                            content,
                            lastModified: stats.mtime.getTime()
                        })
                    } catch (error) {
                        console.warn(`Failed to read file ${fullPath}:`, error)
                    }
                }
            }
        }

        await scanDirectory(workspacePath)
        return files
    }

    private async writeFilesToWorkspace(workspacePath: string, files: Array<{
        id: string
        name: string
        relativePath: string
        content: string
        language: string
        lastModified: number
    }>): Promise<void> {
        for (const file of files) {
            try {
                const fullPath = path.join(workspacePath, file.relativePath.substring(1))
                const dirPath = path.dirname(fullPath)
                
                // Create directory if it doesn't exist
                await fs.promises.mkdir(dirPath, { recursive: true })
                
                // Write file content
                await fs.promises.writeFile(fullPath, file.content, 'utf-8')
                
                // Update file timestamp
                const date = new Date(file.lastModified)
                await fs.promises.utimes(fullPath, date, date)
                
            } catch (error) {
                console.error(`Failed to write file ${file.relativePath}:`, error)
            }
        }
    }

    private async handleFileUpdate(uri: vscode.Uri): Promise<void> {
        const socket = this.provider.getSocket()
        const token = this.provider.getToken()
        const project = this.provider.getCurrentProject()
        const room = this.provider.getCurrentRoom()

        if (!socket || !token || !project || !room) {
            return
        }

        const workspaceFolder = vscode.workspace.workspaceFolders?.find(
            folder => uri.fsPath.startsWith(folder.uri.fsPath)
        )

        if (!workspaceFolder) {
            return
        }

        try {
            const stats = await fs.promises.stat(uri.fsPath)
            const content = await fs.promises.readFile(uri.fsPath, 'utf-8')
            const relativePath = path.relative(workspaceFolder.uri.fsPath, uri.fsPath).replace(/\\/g, '/')

            socket.emit('sync-files', {
                token,
                roomId: room.id,
                projectId: project.id,
                files: [{
                    relativePath: '/' + relativePath,
                    content,
                    lastModified: stats.mtime.getTime()
                }]
            })
        } catch (error) {
            console.error(`Failed to sync file update for ${uri.fsPath}:`, error)
        }
    }

    private async handleFileDelete(uri: vscode.Uri): Promise<void> {
        const socket = this.provider.getSocket()
        const token = this.provider.getToken()
        const project = this.provider.getCurrentProject()
        const room = this.provider.getCurrentRoom()

        if (!socket || !token || !project || !room) {
            return
        }

        const workspaceFolder = vscode.workspace.workspaceFolders?.find(
            folder => uri.fsPath.startsWith(folder.uri.fsPath)
        )

        if (!workspaceFolder) {
            return
        }

        const relativePath = path.relative(workspaceFolder.uri.fsPath, uri.fsPath).replace(/\\/g, '/')

        // This would need to be implemented on the server side
        socket.emit('delete-file', {
            token,
            roomId: room.id,
            projectId: project.id,
            filePath: '/' + relativePath
        })
    }

    private shouldIgnoreFile(relativePath: string): boolean {
        const ignorePatterns = [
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
            /\.pyc$/,
            /target/,
            /\.cargo/,
            /\.rustc_info\.json$/,
            /vendor/,
            /\.env$/,
            /\.env\.local$/,
            /\.env\.production$/,
            /\.env\.development$/
        ]

        return ignorePatterns.some(pattern => pattern.test(relativePath))
    }
}