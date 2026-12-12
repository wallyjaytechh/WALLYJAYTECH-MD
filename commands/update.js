const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const settings = require('../settings');
const isOwnerOrSudo = require('../lib/isOwner');

const MIN_UPTIME_BEFORE_EXIT_SEC = 65;

// Files/folders that must survive every update (login session, saved data, secrets).
const PROTECTED = [
    'session',
    'sessions',
    'auth_info_baileys',
    'data',
    '.env',
    'baileys_store.json'
];
const BACKUP_DIR = path.join(process.cwd(), '.update_backup');

function getProtectedList() {
    const extraSessions = [];
    try {
        for (const entry of fs.readdirSync(process.cwd())) {
            if (entry.startsWith('session_slot_') || entry.startsWith('session_backup_slot_')) {
                extraSessions.push(entry);
            }
        }
    } catch {}
    return [...new Set([...PROTECTED, ...extraSessions])];
}

function backupProtected() {
    try { fs.rmSync(BACKUP_DIR, { recursive: true, force: true }); } catch {}
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    for (const name of getProtectedList()) {
        const src = path.join(process.cwd(), name);
        if (fs.existsSync(src)) {
            fs.cpSync(src, path.join(BACKUP_DIR, name), { recursive: true, force: true });
        }
    }
}

function restoreProtected() {
    try {
        if (!fs.existsSync(BACKUP_DIR)) return;
        for (const name of fs.readdirSync(BACKUP_DIR)) {
            const from = path.join(BACKUP_DIR, name);
            const to = path.join(process.cwd(), name);
            fs.cpSync(from, to, { recursive: true, force: true });
        }
    } catch (e) {
        console.error('Restore of protected files failed:', e);
    } finally {
        try { fs.rmSync(BACKUP_DIR, { recursive: true, force: true }); } catch {}
    }
}

function run(cmd) {
    return new Promise((resolve, reject) => {
        exec(cmd, { windowsHide: true, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
            if (err) {
                const msg = (stderr || stdout || err.message || 'Command failed').toString().trim();
                return reject(new Error(msg));
            }
            resolve((stdout || '').toString());
        });
    });
}

function readPackageJsonRaw() {
    try {
        return fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8');
    } catch {
        return '';
    }
}

async function hasGitRepo() {
    const gitDir = path.join(process.cwd(), '.git');
    if (!fs.existsSync(gitDir)) return false;
    try {
        await run('git --version');
        await run('git rev-parse --is-inside-work-tree');
        return true;
    } catch {
        return false;
    }
}

async function resolveGitTargetRef() {
    const candidates = ['origin/main', 'origin/master'];
    for (const ref of candidates) {
        try {
            await run(`git rev-parse --verify ${ref}`);
            return ref;
        } catch {}
    }
    try {
        const headBranch = (await run('git symbolic-ref --short HEAD')).trim();
        if (headBranch) {
            await run(`git rev-parse --verify origin/${headBranch}`);
            return `origin/${headBranch}`;
        }
    } catch {}
    throw new Error('Could not find origin/main or origin/master on remote.');
}

async function updateViaGit() {
    const lockFile = path.join(process.cwd(), '.git', 'index.lock');
    if (fs.existsSync(lockFile)) {
        try { fs.unlinkSync(lockFile); } catch {}
    }
    const oldRev = (await run('git rev-parse --short HEAD').catch(() => 'unknown')).trim();
    await run('git fetch --all --prune');
    const targetRef = await resolveGitTargetRef();
    const newRevFull = (await run(`git rev-parse ${targetRef}`)).trim();
    await run(`git reset --hard ${newRevFull}`);
    const newRev = newRevFull.slice(0, 7);
    return { method: 'git', oldRev, newRev, ref: targetRef };
}

function downloadFile(url, dest, visited = new Set()) {
    return new Promise((resolve, reject) => {
        try {
            if (visited.has(url) || visited.size > 5) return reject(new Error('Too many redirects'));
            visited.add(url);
            const useHttps = url.startsWith('https://');
            const client = useHttps ? require('https') : require('http');
            const req = client.get(
                url,
                { headers: { 'User-Agent': 'Bot-Updater', Accept: '*/*' } },
                (res) => {
                    if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
                        const location = res.headers.location;
                        if (!location) {
                            return reject(new Error(`HTTP ${res.statusCode} without Location`));
                        }
                        const nextUrl = new URL(location, url).toString();
                        res.resume();
                        return downloadFile(nextUrl, dest, visited).then(resolve).catch(reject);
                    }
                    if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
                    const file = fs.createWriteStream(dest);
                    res.pipe(file);
                    file.on('finish', () => file.close(resolve));
                    file.on('error', (err) => {
                        try { file.close(() => {}); } catch {}
                        fs.unlink(dest, () => reject(err));
                    });
                }
            );
            req.on('error', (err) => {
                fs.unlink(dest, () => reject(err));
            });
        } catch (e) {
            reject(e);
        }
    });
}

async function extractZip(zipPath, outDir) {
    if (process.platform === 'win32') {
        await run(
            `powershell -NoProfile -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${outDir.replace(/\\/g, '/')}' -Force"`
        );
        return;
    }
    try {
        await run('command -v unzip');
        await run(`unzip -o '${zipPath}' -d '${outDir}'`);
        return;
    } catch {}
    try {
        await run('command -v 7z');
        await run(`7z x -y '${zipPath}' -o'${outDir}'`);
        return;
    } catch {}
    try {
        await run('busybox unzip -h');
        await run(`busybox unzip -o '${zipPath}' -d '${outDir}'`);
        return;
    } catch {}
    throw new Error('No system unzip tool found.');
}

function copyRecursive(src, dest, ignore = [], relative = '', outList = []) {
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
        if (ignore.includes(entry)) continue;
        const s = path.join(src, entry);
        const d = path.join(dest, entry);
        const stat = fs.lstatSync(s);
        if (stat.isDirectory()) {
            copyRecursive(s, d, ignore, path.join(relative, entry), outList);
        } else {
            fs.copyFileSync(s, d);
            if (outList) outList.push(path.join(relative, entry).replace(/\\/g, '/'));
        }
    }
}

async function updateViaZip(sock, chatId, message, zipOverride) {
    const zipUrl = (
        zipOverride ||
        settings.updateZipUrl ||
        process.env.UPDATE_ZIP_URL ||
        'https://github.com/wallyjaytechh/WALLYJAYTECH-MD/archive/refs/heads/main.zip'
    ).trim();
    if (!zipUrl) throw new Error('No ZIP URL configured.');

    const tmpDir = path.join(process.cwd(), 'tmp');
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
    const zipPath = path.join(tmpDir, 'update.zip');
    await downloadFile(zipUrl, zipPath);

    const extractTo = path.join(tmpDir, 'update_extract');
    if (fs.existsSync(extractTo)) fs.rmSync(extractTo, { recursive: true, force: true });
    await extractZip(zipPath, extractTo);

    const entries = fs.readdirSync(extractTo);
    const [root] = entries.map((n) => path.join(extractTo, n));
    const srcRoot =
        entries.length === 1 && fs.existsSync(root) && fs.lstatSync(root).isDirectory()
            ? root
            : extractTo;

    const ignore = [
        'node_modules',
        '.git',
        'tmp',
        'tmp/',
        'temp',
        '.update_backup',
        ...getProtectedList(),
    ];
    const copied = [];
    let preservedOwner = null;
    let preservedBotOwner = null;
    try {
        const currentSettings = require('../settings');
        preservedOwner =
            currentSettings && currentSettings.ownerNumber ? String(currentSettings.ownerNumber) : null;
        preservedBotOwner =
            currentSettings && currentSettings.botOwner ? String(currentSettings.botOwner) : null;
    } catch {}

    copyRecursive(srcRoot, process.cwd(), ignore, '', copied);

    if (preservedOwner) {
        try {
            const settingsPath = path.join(process.cwd(), 'settings.js');
            if (fs.existsSync(settingsPath)) {
                let text = fs.readFileSync(settingsPath, 'utf8');
                text = text.replace(/ownerNumber:\s*'[^']*'/, `ownerNumber: '${preservedOwner}'`);
                if (preservedBotOwner) {
                    text = text.replace(/botOwner:\s*'[^']*'/, `botOwner: '${preservedBotOwner}'`);
                }
                fs.writeFileSync(settingsPath, text);
            }
        } catch {}
    }

    try { fs.rmSync(extractTo, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(zipPath, { force: true }); } catch {}
    return { method: 'zip', copiedFiles: copied };
}

function clearSettingsCache() {
    try {
        const resolved = require.resolve('../settings');
        delete require.cache[resolved];
    } catch {}
}

async function executeSharedUpdate(sock, chatId, message, zipOverride) {
    if (!global.__wjtUpdatePromise) {
        global.__wjtUpdatePromise = (async () => {
            const pkgBefore = readPackageJsonRaw();
            backupProtected();
            try {
                let info;
                if (await hasGitRepo()) {
                    info = await updateViaGit();
                } else {
                    info = await updateViaZip(sock, chatId, message, zipOverride);
                }
                const pkgAfter = readPackageJsonRaw();
                if (pkgBefore && pkgAfter && pkgBefore !== pkgAfter) {
                    await run('npm install --no-audit --no-fund --omit=dev').catch(() => {});
                }
                clearSettingsCache();
                return info;
            } finally {
                restoreProtected();
                clearSettingsCache();
            }
        })();
    }

    try {
        return await global.__wjtUpdatePromise;
    } finally {
        global.__wjtUpdatePromise = null;
    }
}

async function updateCommand(sock, chatId, message, zipOverride) {
    const senderId = message?.key?.participant || message?.key?.remoteJid;
    const isOwner = await isOwnerOrSudo(senderId, sock, chatId);

    if (!message?.key?.fromMe && !isOwner) {
        await sock.sendMessage(
            chatId,
            { text: 'Only bot owner or sudo can use .update' },
            { quoted: message }
        );
        return;
    }

    if (global.__wjtBusy || global.__wjtRestartScheduled) {
        await sock.sendMessage(
            chatId,
            { text: '⏳ An update or restart is already in progress. Please wait…' },
            { quoted: message }
        );
        return;
    }

    global.__wjtBusy = 'update';

    try {
        await sock.sendMessage(
            chatId,
            { text: '🔄 Updating the bot, please wait…' },
            { quoted: message }
        );

        if (typeof sock?.setDashboardStatus === 'function') {
            await sock.setDashboardStatus('restarting').catch(() => {});
        }

        const info = await executeSharedUpdate(sock, chatId, message, zipOverride);

        if (typeof sock?.setDashboardStatus === 'function') {
            await sock.setDashboardStatus('restarting').catch(() => {});
        }

        const detail =
            info?.method === 'git'
                ? ` (git ${info.oldRev} → ${info.newRev})`
                : info?.method === 'zip'
                    ? ` (zip: ${info.copiedFiles?.length || 0} files)`
                    : '';

        const waitSec = Math.max(0, Math.ceil(MIN_UPTIME_BEFORE_EXIT_SEC - process.uptime()));
        const exitDelayMs = waitSec > 0 ? waitSec * 1000 + 2000 : 2000;

        await sock.sendMessage(
            chatId,
            {
                text:
                    waitSec > 0
                        ? `✅ Update done${detail}. Cooling down ${waitSec}s before restart to avoid panel crash loop…`
                        : `✅ Update done${detail}. Restarting…`,
            },
            { quoted: message }
        );

        if (!global.__wjtRestartScheduled) {
            global.__wjtRestartScheduled = true;
            setTimeout(() => process.exit(0), exitDelayMs);
        }
    } catch (err) {
        global.__wjtBusy = null;
        console.error('Update failed:', err);
        if (typeof sock?.setDashboardStatus === 'function') {
            await sock.setDashboardStatus('connected').catch(() => {});
        }
        await sock.sendMessage(
            chatId,
            { text: `❌ Update failed:\n${String(err.message || err)}` },
            { quoted: message }
        );
    }
}

module.exports = updateCommand;
