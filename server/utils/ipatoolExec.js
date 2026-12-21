const { execFile } = require('child_process');
const { promisify } = require('util');
const path = require('path');
const { KEYCHAIN_PASSPHRASE } = require('../config/keychain');

const execFileAsync = promisify(execFile);

/** 镜像内置的 ipatool，只读使用，热更新不会覆盖它 */
const BUNDLED_IPATOOL_PATH = path.join(__dirname, '../bin/ipatool');

/** 当前生效的 ipatool 路径：默认内置，热更新后指向 data 卷内的副本 */
let activeIpatoolPath = BUNDLED_IPATOOL_PATH;

function getIpatoolPath() {
    return activeIpatoolPath;
}

function setIpatoolPath(binPath) {
    activeIpatoolPath = binPath || BUNDLED_IPATOOL_PATH;
}

/** Linux Docker 无 GUI keyring 时避免 dbus 阻塞 */
const IPATOOL_EXEC_ENV = {
    ...process.env,
    DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS || 'unix:path=/nonexistent',
};

function appendCommonArgs(args) {
    return [
        ...args,
        '--keychain-passphrase', KEYCHAIN_PASSPHRASE ?? '',
        '--non-interactive',
        '--format', 'json',
    ];
}

/**
 * 以参数数组执行 ipatool（不经过 shell）
 * @param {string[]} args - 子命令及参数（不含公共 flag）
 * @param {{ timeout?: number, env?: NodeJS.ProcessEnv, maxBuffer?: number }} options
 * @returns {Promise<{ error: Error | null, stdout: string, stderr: string }>}
 */
function execIpatool(args, options = {}) {
    const {
        timeout = 30000,
        env = IPATOOL_EXEC_ENV,
        maxBuffer = 10 * 1024 * 1024,
    } = options;

    return new Promise((resolve) => {
        execFile(
            getIpatoolPath(),
            appendCommonArgs(args),
            { timeout, env, maxBuffer },
            (error, stdout, stderr) => {
                resolve({
                    error: error || null,
                    stdout: stdout ?? '',
                    stderr: stderr ?? '',
                });
            }
        );
    });
}

/**
 * 执行指定二进制的 --version 并解析版本号（失败时抛错）
 * @param {string} binPath
 * @returns {Promise<string>}
 */
async function readIpatoolVersion(binPath) {
    const { stdout, stderr } = await execFileAsync(binPath, ['--version'], {
        env: IPATOOL_EXEC_ENV,
        timeout: 15000,
        maxBuffer: 8192,
    });
    const line = (stdout || stderr || '').trim().split('\n').find(Boolean) || '';
    const version = line.match(/version\s+(\S+)/i)?.[1] || line || null;
    if (!version) {
        throw new Error('empty version');
    }
    return version;
}

/** @type {string | null} 启动时探测 ipatool --version 后缓存 */
let ipatoolVersion = null;

async function probeIpatoolVersion() {
    try {
        ipatoolVersion = await readIpatoolVersion(getIpatoolPath());
        if (process.env.ENABLE_MORE_LOGS === 'true') {
            console.log('\x1b[32mipatool -v:\x1b[33m', ipatoolVersion, '\x1b[0m');
        }
    } catch {
        ipatoolVersion = null;
        console.error('\x1b[31mFailed to verify ipatool dependency\x1b[0m');
    }
    return ipatoolVersion;
}

function getIpatoolVersion() {
    return ipatoolVersion;
}

module.exports = {
    BUNDLED_IPATOOL_PATH,
    IPATOOL_EXEC_ENV,
    getIpatoolPath,
    setIpatoolPath,
    execIpatool,
    readIpatoolVersion,
    probeIpatoolVersion,
    getIpatoolVersion,
};
