const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const settings = require('../settings');
const isOwnerOrSudo = require('../lib/isOwner');

const MIN_UPTIME_BEFORE_EXIT_SEC = 65;
const DEFAULT_REPO = 'wallyjaytechh/WALLYJAYTECH-MD';
const DEFAULT_BRANCH = 'main';
const LAST_SHA_FILE = path.join(process.cwd(), '.last_update_sha');

const PROTECTED = [
    'session',
    'sessions',
    'auth_info_baileys',
    'data',
    '.env',
    'baileys_store.json'
];

function logStep(...args) {
    process.stderr.write(
        '[Update] ' +
            args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ') +
            '\n'
    );
}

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

function run(cmd, timeoutMs = 45000) {
    return new Promise((resolve, reject) => {
        exec(
            cmd,
            {
                windowsHide: true,
                timeout: timeoutMs,
                maxBuffer: 10 * 1024 * 1024,
                env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
            },
            (err, stdout, stderr) => {
                if (err) {
                    const msg = (stderr || stdout || err.message || 'Command failed').toString().trim();
                    return reject(new Error(msg));
                }
                resolve((stdout || '').toString());
            }
        );
    });
}

function readPackageJsonRaw() {
    try {
        return fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8');
    } catch {
        return '';
    }
}

function readLastSha() {
    try {
        return fs.readFileSync(LAST_SHA_FILE, 'utf8').trim();
    } catch {
        return '';
    }
}

function writeLastSha(sha) {
    try {
        if (sha) fs.writeFileSync(LAST_SHA_FILE, String(sha).trim());
    } catch {}
}

function fetchJson(url) {
    return new Promise((resolve, reject) => {
        const req = https.get(
            url,
            {
                headers: {
                    'User-Agent': 'WALLYJAYTECH-MD-Updater',
                    Accept: 'application/vnd.github+json',
                    'Cache-Control': 'no-cache, no-store, must-revalidate',
                    Pragma: 'no-cache',
                },
            },
            (res) => {
                let body = '';
                res.on('data', (chunk) => (body += chunk));
                res.on('end', () => {
                    if (res.statusCode !== 200) {
                        return reject(new Error(`GitHub API HTTP ${res.statusCode}`));
                    }
                    try {
                        resolve(JSON.parse(body));
                    } catch (e) {
                        reject(new Error('Invalid JSON from GitHub API'));
                    }
                });
            }
        );
        req.on('error', reject);
        req.setTimeout(15000, () => {
            req.destroy(new Error('GitHub API request timed out'));
        });
    });
}

function parseRepoFromZipUrl(zipUrl) {
    const match = String(zipUrl || '').match(
        /github\.com\/([^/]+\/[^/]+)\/archive\/refs\/heads\/([^/.]+)\.zip/i
    );
    if (match) {
        return { repo: match[1], branch: match[2] };
    }
    return { repo: DEFAULT_REPO, branch: DEFAULT_BRANCH };
}

async function getLatestCommitSha(repo, branch) {
    const apiUrl = `https://api.github.com/repos/${repo}/commits/${encodeURIComponent(branch)}?t=${Date.now()}`;
    const data = await fetchJson(apiUrl);
    if (!data?.sha) {
        throw new Error('Could not resolve latest commit SHA from GitHub.');
    }
    return String(data.sha).trim();
}

async function hasGitRepo() {
    const gitDir = path.join(process.cwd(), '.git');
    if (!fs.existsSync(gitDir)) return false;
    try {
        await run('git --version', 5000);
        await run('git rev-parse --is-inside-work-tree', 5000);
        return true;
    } catch {
        return false;
    }
}

async function resolveGitTargetRef() {
    const candidates = ['origin/main', 'origin/master'];
    for (const ref of candidates) {
        try {
            await run(`git rev-parse --verify ${ref}`, 5000);
            return ref;
        } catch {}
    }
    try {
        const headBranch = (await run('git symbolic-ref --short HEAD', 5000)).trim();
        if (headBranch) {
            await run(`git rev-parse --verify origin/${headBranch}`, 5000);
            return `origin/${headBranch}`;
        }
    } catch {}
    throw new Error('Could not find origin/main or origin/master on remote.');
}

async function updateViaGit() {
    logStep('Updating via git...');
    const lockFile = path.join(process.cwd(), '.git', 'index.lock');
    if (fs.existsSync(lockFile)) {
        try { fs.unlinkSync(lockFile); } catch {}
    }
    const oldRev = (await run('git rev-parse --short HEAD', 5000).catch(() => 'unknown')).trim();
    await run('git fetch origin --prune --force', 30000);
    const targetRef = await resolveGitTargetRef();
    const newRevFull = (await run(`git rev-parse ${targetRef}`, 5000)).trim();
    await run(`git reset --hard ${newRevFull}`, 20000);
    const newRev = newRevFull.slice(0, 7);
    writeLastSha(newRevFull);
    logStep(`Git updated: ${oldRev} -> ${newRev}`);
    return {
        method: 'git',
        oldRev,
        newRev,
        changed: oldRev !== newRev,
        ref: targetRef,
    };
}

function downloadFile(url, dest, visited = new Set()) {
    return new Promise((resolve, reject) => {
        try {
            if (visited.has(url) || visited.size > 6) {
                return reject(new Error('Too many redirects'));
            }
            visited.add(url);
            const useHttps = url.startsWith('https://');
            const client = useHttps ? https : http;
            const req = client.get(
                url,
                {
                    headers: {
                        'User-Agent': 'WALLYJAYTECH-MD-Updater',
                        Accept: '*/*',
                        'Cache-Control': 'no-cache, no-store, must-revalidate',
                        Pragma: 'no-cache',
                    },
                },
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
                    if (res.statusCode !== 200) {
                        return reject(new Error(`HTTP ${res.statusCode}`));
                    }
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
            req.setTimeout(30000, () => {
                req.destroy(new Error('Download timed out'));
            });
        } catch (e) {
            reject(e);
        }
    });
}

async function extractZip(zipPath, outDir) {
    if (process.platform === 'win32') {
        await run(
            `powershell -NoProfile -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${outDir.replace(/\\/g, '/')}' -Force"`,
            45000
        );
        return;
    }
    try {
        await run('command -v unzip', 5000);
        await run(`unzip -oq '${zipPath}' -d '${outDir}'`, 45000);
        return;
    } catch {}
    try {
        await run('command -v 7z', 5000);
        await run(`7z x -y '${zipPath}' -o'${outDir}'`, 45000);
        return;
    } catch {}
    try {
        await run('busybox unzip -h', 5000);
        await run(`busybox unzip -oq '${zipPath}' -d '${outDir}'`, 45000);
        return;
    } catch {}
    throw new Error('No system unzip tool found.');
}

async function copyRecursiveAsync(src, dest, ignoreSet, relative = '', outList = []) {
    await fs.promises.mkdir(dest, { recursive: true });
    const entries = await fs.promises.readdir(src, { withFileTypes: true });
    for (const entry of entries) {
        if (ignoreSet.has(entry.name)) continue;
        const s = path.join(src, entry.name);
        const d = path.join(dest, entry.name);
        if (entry.isDirectory()) {
            await copyRecursiveAsync(s, d, ignoreSet, path.join(relative, entry.name), outList);
        } else if (entry.isFile()) {
            await fs.promises.copyFile(s, d);
            outList.push(path.join(relative, entry.name).replace(/\\/g, '/'));
        }
    }
}

async function updateViaZip(sock, chatId, message, zipOverride) {
    const baseZipUrl = (
        zipOverride ||
        settings.updateZipUrl ||
        process.env.UPDATE_ZIP_URL ||
        `https://github.com/${DEFAULT_REPO}/archive/refs/heads/${DEFAULT_BRANCH}.zip`
    ).trim();

    if (!baseZipUrl) throw new Error('No ZIP URL configured.');

    const oldSha = readLastSha();
    let downloadUrl = baseZipUrl;
    let latestSha = '';

    if (!zipOverride && /github\.com/i.test(baseZipUrl)) {
        const { repo, branch } = parseRepoFromZipUrl(baseZipUrl);
        logStep(`Resolving latest commit for ${repo}@${branch}...`);
        try {
            latestSha = await getLatestCommitSha(repo, branch);
            downloadUrl = `https://github.com/${repo}/archive/${latestSha}.zip`;
            logStep(`Resolved SHA: ${latestSha.slice(0, 7)}`);
        } catch (e) {
            logStep(`GitHub API fallback: ${e.message}`);
            const sep = baseZipUrl.includes('?') ? '&' : '?';
            downloadUrl = `${baseZipUrl}${sep}t=${Date.now()}`;
        }
    }

    const tmpDir = path.join(process.cwd(), 'tmp');
    await fs.promises.mkdir(tmpDir, { recursive: true });
    const zipPath = path.join(tmpDir, `update_${Date.now()}.zip`);

    logStep('Downloading update archive...');
    await downloadFile(downloadUrl, zipPath);

    const extractTo = path.join(tmpDir, 'update_extract');
    await fs.promises.rm(extractTo, { recursive: true, force: true }).catch(() => {});

    logStep('Extracting archive...');
    await extractZip(zipPath, extractTo);

    const entries = await fs.promises.readdir(extractTo);
    const [root] = entries.map((n) => path.join(extractTo, n));
    const srcRoot =
        entries.length === 1 && fs.existsSync(root) && fs.lstatSync(root).isDirectory()
            ? root
            : extractTo;

    const ignoreSet = new Set([
        'node_modules',
        '.git',
        'tmp',
        'temp',
        '.update_backup',
        '.last_update_sha',
        ...getProtectedList(),
    ]);

    let preservedOwner = null;
    let preservedBotOwner = null;
    try {
        const currentSettings = require('../settings');
        preservedOwner =
            currentSettings && currentSettings.ownerNumber ? String(currentSettings.ownerNumber) : null;
        preservedBotOwner =
            currentSettings && currentSettings.botOwner ? String(currentSettings.botOwner) : null;
    } catch {}

    logStep('Copying updated files...');
    const copied = [];
    await copyRecursiveAsync(srcRoot, process.cwd(), ignoreSet, '', copied);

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

    if (latestSha) {
        writeLastSha(latestSha);
    }

    await fs.promises.rm(extractTo, { recursive: true, force: true }).catch(() => {});
    await fs.promises.rm(zipPath, { force: true }).catch(() => {});

    logStep(`Copied ${copied.length} files.`);
    return {
        method: 'zip',
        copiedFiles: copied,
        oldRev: oldSha ? oldSha.slice(0, 7) : 'none',
        newRev: latestSha ? latestSha.slice(0, 7) : 'latest',
        changed: !latestSha || oldSha !== latestSha,
    };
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
            try {
                let info;
                if (await hasGitRepo()) {
                    info = await updateViaGit();
                } else {
                    info = await updateViaZip(sock, chatId, message, zipOverride);
                }
                const pkgAfter = readPackageJsonRaw();
                if (pkgBefore && pkgAfter && pkgBefore !== pkgAfter) {
                    logStep('package.json changed, running npm install...');
                    await run('npm install --no-audit --no-fund --omit=dev', 60000).catch((e) =>
                        logStep('npm install warning:', e.message)
                    );
                }
                clearSettingsCache();
                return info;
            } finally {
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
            { text: '🔄 Checking GitHub for latest commit and updating…' },
            { quoted: message }
        );

        const info = await executeSharedUpdate(sock, chatId, message, zipOverride);

        if (typeof sock?.setDashboardStatus === 'function') {
            await sock.setDashboardStatus('restarting').catch(() => {});
        }

        const detail =
            info?.method === 'git'
                ? ` (git ${info.oldRev} → ${info.newRev})`
                : info?.method === 'zip'
                    ? ` (commit ${info.oldRev} → ${info.newRev}, ${info.copiedFiles?.length || 0} files)`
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
        ).catch((e) => logStep('Failed sending done message:', e.message || e));

        if (!global.__wjtRestartScheduled) {
            global.__wjtRestartScheduled = true;
            setTimeout(() => process.exit(0), exitDelayMs);
        }
    } catch (err) {
        global.__wjtBusy = null;
        logStep('Update failed:', err?.message || err);
        if (typeof sock?.setDashboardStatus === 'function') {
            await sock.setDashboardStatus('connected').catch(() => {});
        }
        await sock.sendMessage(
            chatId,
            { text: `❌ Update failed:\n${String(err?.message || err)}` },
            { quoted: message }
        ).catch((e) => logStep('Failed sending error message:', e.message || e));
    }
}

module.exports = updateCommand;
