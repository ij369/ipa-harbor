const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { execFile } = require('child_process');
const { promisify } = require('util');
const {
    BUNDLED_IPATOOL_PATH,
    setIpatoolPath,
    readIpatoolVersion,
    probeIpatoolVersion,
    getIpatoolVersion,
} = require('./ipatoolExec');
const web = require('./ipatoolGithubWeb');
const { buildGithubHeaders, firstLine, commitDate } = require('./githubApi');
const wsManager = require('./websocketServer');

const execFileAsync = promisify(execFile);

const IPATOOL_REPO = 'majd/ipatool';
const IPATOOL_GITHUB_URL = `https://github.com/${IPATOOL_REPO}`;
const GITHUB_API_BASE = `https://api.github.com/repos/${IPATOOL_REPO}`;
const GITHUB_SHA_ACCEPT = 'application/vnd.github.sha';

/** 热更新的 ipatool 存放于 data 卷，容器重建后仍保留；镜像内置的 bin/ipatool 不会被改动 */
const RUNTIME_DIR = path.join(__dirname, '../data/.ipatool-runtime');
const STATE_FILE = path.join(RUNTIME_DIR, 'active.json');

/** 内置版本所在日期的提交缓存：内置版本固定不变，落盘后 GitHub 限流时可兜底展示 */
const BUNDLED_DAY_CACHE_FILE = path.join(__dirname, '../data/.ipatool-cache/bundled-day.json');
/** 取内置 commit 前后各 24 小时，保证任意时区下“所在日期”都完整 */
const BUNDLED_DAY_WINDOW_MS = 24 * 60 * 60 * 1000;
const BUNDLED_DAY_RETRY_MS = 10 * 60 * 1000;

const LATEST_CACHE_TTL_MS = 10 * 60 * 1000;
const GITHUB_API_TIMEOUT_MS = 15000;
const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;
/** 时间线最多展示的 commit 数（含内置版本），超出的中间部分折叠 */
const TIMELINE_MAX_NODES = 30;
const COMPARE_PAGE_SIZE = 30;

/** Node 平台标识 → ipatool Release 资产命名 */
const RELEASE_ASSET_OS = { linux: 'linux', darwin: 'macos' };
const RELEASE_ASSET_ARCH = { x64: 'amd64', arm64: 'arm64' };

const RELEASE_TAG_PATTERN = /^v?\d+\.\d+\.\d+$/;
const VERSION_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)(?:-dev\.([0-9a-f]{7,40}))?$/i;

/** 更新进度阶段：preparing → downloading → verifying → installing */
function emitProgress(progress) {
    try {
        wsManager.broadcastToDefault('ipatool-core-progress', progress);
    } catch (error) {
        console.warn('推送内核更新进度失败:', error.message);
    }
}

class IpatoolCoreError extends Error {
    /**
     * @param {string} errorCode - 对应前端 apiErrorDetails 的 key
     * @param {string} message - 中文原文，便于日志排查
     */
    constructor(errorCode, message) {
        super(message);
        this.errorCode = errorCode;
    }
}

/** @type {{ version: string, tag: string, commit: string | null, binary: string, installedAt: string } | null} */
let runtimeState = null;
/** @type {Promise<object> | null} 进行中的更新/恢复，防止并发 */
let pendingOperation = null;
let latestReleaseCache = { value: null, expiresAt: 0 };
const commitCache = new Map();
const compareCache = new Map();
/** 镜像内置 ipatool 的版本号，启动时读取（热更新不会改变它） */
let bundledVersion = null;
let timelineCache = { key: null, value: null, expiresAt: 0 };
/** @type {{ commit: string, cachedAt: string, nodes: Array<{ commit: string, message: string | null, date: string | null }> } | null} */
let bundledDayCache = null;
let bundledDayRetryAt = 0;

function parseIpatoolVersion(version) {
    const match = String(version || '').trim().match(VERSION_PATTERN);
    if (!match) {
        return null;
    }
    return {
        base: [Number(match[1]), Number(match[2]), Number(match[3])],
        devCommit: match[4] ? match[4].toLowerCase() : null,
    };
}

/** 比较 ipatool 版本：X.Y.Z-dev.hash 视为在 X.Y.Z 之后；无法解析时返回 0 */
function compareIpatoolVersion(a, b) {
    const versionA = parseIpatoolVersion(a);
    const versionB = parseIpatoolVersion(b);
    if (!versionA || !versionB) {
        return 0;
    }
    for (let i = 0; i < 3; i += 1) {
        if (versionA.base[i] !== versionB.base[i]) {
            return versionA.base[i] > versionB.base[i] ? 1 : -1;
        }
    }
    return Number(Boolean(versionA.devCommit)) - Number(Boolean(versionB.devCommit));
}

/** 去掉开发版末尾的 commit hash 与 -dev 后缀（hash 单独展示，-dev 以“源码构建”标记展示） */
function toDisplayVersion(version) {
    if (!version) {
        return null;
    }
    return String(version)
        .replace(/^v/i, '')
        .replace(/\.[0-9a-f]{7,40}$/i, '')
        .replace(/-dev$/i, '');
}

/** -dev 版本表示由源码编译而来 */
function isSourceBuild(version) {
    return /-dev(\.|$)/i.test(String(version || ''));
}

function isSameCommit(a, b) {
    if (!a || !b) {
        return false;
    }
    const left = a.toLowerCase();
    const right = b.toLowerCase();
    return left.startsWith(right) || right.startsWith(left);
}

/** 取当前平台的安装包与校验文件；资产列表缺失（网页入口）时按固定命名规则拼接 */
function resolveReleaseAssets(latest, suffix) {
    if (latest.assets) {
        const asset = latest.assets.find((item) => item.name.endsWith(suffix));
        return {
            asset,
            checksumAsset: asset && latest.assets.find((item) => item.name === `${asset.name}.sha256sum`),
        };
    }

    const name = `ipatool-${latest.version}${suffix}`;
    const url = `${IPATOOL_GITHUB_URL}/releases/download/${latest.tag}/${name}`;
    return {
        asset: { name, url },
        checksumAsset: { name: `${name}.sha256sum`, url: `${url}.sha256sum` },
    };
}

function getReleaseAssetSuffix() {
    const osName = RELEASE_ASSET_OS[process.platform];
    const arch = RELEASE_ASSET_ARCH[process.arch];
    return osName && arch ? `-${osName}-${arch}.tar.gz` : null;
}

async function githubRequest(pathname, accept = 'application/vnd.github+json') {
    let response;
    try {
        response = await fetch(`${GITHUB_API_BASE}${pathname}`, {
            headers: buildGithubHeaders(accept),
            signal: AbortSignal.timeout(GITHUB_API_TIMEOUT_MS),
        });
    } catch (error) {
        throw new IpatoolCoreError('IPATOOL_CORE_GITHUB_UNAVAILABLE', `GitHub 请求失败: ${error.message}`);
    }

    if (!response.ok) {
        const rateLimited = response.status === 429
            || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0');
        throw new IpatoolCoreError(
            rateLimited ? 'IPATOOL_CORE_GITHUB_RATE_LIMITED' : 'IPATOOL_CORE_GITHUB_UNAVAILABLE',
            `GitHub 请求失败 (${response.status}): ${pathname}`
        );
    }

    return accept === GITHUB_SHA_ACCEPT ? (await response.text()).trim() : response.json();
}

/** tag / 分支 / 短 hash → 完整 commit sha（结果缓存） */
async function resolveCommit(ref, { cache = true } = {}) {
    if (cache && commitCache.has(ref)) {
        return commitCache.get(ref);
    }

    if (RELEASE_TAG_PATTERN.test(ref)) {
        const tagCommit = await web.getGitRefs().then((refs) => refs.tags.get(ref)).catch(() => null);
        if (tagCommit) {
            commitCache.set(ref, tagCommit);
            return tagCommit;
        }
    }

    const sha = (await githubRequest(`/commits/${encodeURIComponent(ref)}`, GITHUB_SHA_ACCEPT)).toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(sha)) {
        throw new IpatoolCoreError('IPATOOL_CORE_GITHUB_UNAVAILABLE', `无法解析 commit: ${ref}`);
    }
    if (cache) {
        commitCache.set(ref, sha);
    }
    return sha;
}

async function fetchLatestRelease(forceRefresh = false) {
    if (!forceRefresh && latestReleaseCache.value && latestReleaseCache.expiresAt > Date.now()) {
        return latestReleaseCache.value;
    }

    try {
        const tag = await web.fetchLatestReleaseTag();
        const commit = await resolveCommit(tag);
        const value = {
            tag,
            version: tag.replace(/^v/i, ''),
            commit,
            publishedAt: null,
            url: `${IPATOOL_GITHUB_URL}/releases/tag/${tag}`,
            // 网页入口拿不到资产列表，安装时按固定命名规则拼接下载地址
            assets: null,
        };
        latestReleaseCache = { value, expiresAt: Date.now() + LATEST_CACHE_TTL_MS };
        return value;
    } catch (error) {
        console.warn('通过网页入口检测 ipatool 最新版本失败，改用 GitHub API:', error.message);
    }

    const release = await githubRequest('/releases/latest');
    const tag = String(release?.tag_name || '');
    if (!RELEASE_TAG_PATTERN.test(tag)) {
        throw new IpatoolCoreError('IPATOOL_CORE_GITHUB_UNAVAILABLE', `Release tag 格式异常: ${tag}`);
    }

    const value = {
        tag,
        version: tag.replace(/^v/i, ''),
        commit: await resolveCommit(tag),
        publishedAt: release.published_at || null,
        url: release.html_url || `${IPATOOL_GITHUB_URL}/releases/tag/${tag}`,
        assets: (release.assets || []).map((asset) => ({
            name: asset.name,
            url: asset.browser_download_url,
            size: asset.size,
        })),
    };
    latestReleaseCache = { value, expiresAt: Date.now() + LATEST_CACHE_TTL_MS };
    return value;
}

/** 从版本号推断 commit：开发版取末尾 hash，正式版用 tag 反查 */
async function commitFromVersion(version) {
    const parsed = parseIpatoolVersion(version);
    if (!parsed) {
        return null;
    }
    if (parsed.devCommit) {
        return parsed.devCommit;
    }
    return resolveCommit(`v${String(version).replace(/^v/i, '')}`).catch(() => null);
}

/** 当前生效内核的版本与 commit：热更新的读状态文件，内置的从版本号推断 */
async function describeCurrent() {
    const version = getIpatoolVersion();
    let commit = runtimeState?.commit || null;

    if (!commit && version) {
        commit = await commitFromVersion(version);
    }

    return {
        version,
        commit,
        source: runtimeState ? 'runtime' : 'bundled',
    };
}

function indexInFeed(entries, commit) {
    return entries.findIndex((entry) => isSameCommit(entry.commit, commit));
}

/** 以 commit 先后为准判断 Release 是否更新；比对失败时退回版本号比较 */
async function isReleaseNewer(current, latest) {
    if (!latest) {
        return false;
    }

    if (current.commit && latest.commit) {
        if (isSameCommit(current.commit, latest.commit)) {
            return false;
        }

        // 两个 commit 都在 main 最近提交里时，直接按先后判断，无需调用 API
        const feed = await web.getMainFeed().catch(() => null);
        if (feed) {
            const currentIndex = indexInFeed(feed, current.commit);
            const latestIndex = indexInFeed(feed, latest.commit);
            if (currentIndex >= 0 && latestIndex >= 0) {
                return latestIndex < currentIndex;
            }
        }

        const key = `${current.commit}...${latest.commit}`;
        try {
            let status = compareCache.get(key);
            if (!status) {
                const result = await githubRequest(`/compare/${key}?per_page=1`);
                status = result?.status;
                if (status) {
                    compareCache.set(key, status);
                }
            }
            if (status === 'ahead') {
                return true;
            }
            if (status === 'behind' || status === 'identical') {
                return false;
            }
        } catch (error) {
            console.warn('ipatool commit 比对失败，改用版本号比较:', error.message);
        }
    }

    return compareIpatoolVersion(latest.version, current.version) > 0;
}

function formatCommit(commit) {
    if (!commit) {
        return { commit: null, shortCommit: null, commitUrl: null };
    }
    return {
        commit,
        shortCommit: commit.slice(0, 7),
        commitUrl: `${IPATOOL_GITHUB_URL}/commit/${commit}`,
    };
}

function toTimelineNode(commit) {
    return {
        commit: String(commit.sha).toLowerCase(),
        message: firstLine(commit.commit?.message),
        date: commitDate(commit),
    };
}

/**
 * 从内置版本到 main 最新提交的 commit 列表（旧 → 新）。
 * 内置版本不是 main 的祖先时（如自行构建的分支）只保留内置与 Release 两个节点。
 */
async function fetchTimelineNodes(baseCommit, releaseCommit, forceRefresh) {
    const cacheKey = `${baseCommit}|${releaseCommit}`;
    if (!forceRefresh && timelineCache.key === cacheKey && timelineCache.expiresAt > Date.now()) {
        return timelineCache.value;
    }

    // 内置版本在 main 最近提交里时，直接从 feed 截取，无需调用 API
    const feed = await web.getMainFeed().catch(() => null);
    const baseIndex = feed ? indexInFeed(feed, baseCommit) : -1;
    if (feed && baseIndex >= 0) {
        const value = { nodes: feed.slice(0, baseIndex + 1).reverse(), hiddenCount: 0 };
        timelineCache = { key: cacheKey, value, expiresAt: Date.now() + LATEST_CACHE_TTL_MS };
        return value;
    }

    // 内置版本太老，退回 compare API；直接用分支名比较，省去单独解析 main 的一次请求
    const compareUrl = (page) => `/compare/${baseCommit}...main?per_page=${COMPARE_PAGE_SIZE}&page=${page}`;
    const firstPage = await githubRequest(compareUrl(1));

    let nodes;
    let totalCommits = 0;
    let headCommit = null;
    if ((firstPage?.status === 'ahead' || firstPage?.status === 'identical') && firstPage.merge_base_commit) {
        totalCommits = firstPage.total_commits || (firstPage.commits || []).length;
        let commits = firstPage.commits || [];

        // 间隔很大时只取最新的若干页，保证时间线顶部是最新提交
        if (totalCommits > COMPARE_PAGE_SIZE) {
            const lastPage = Math.ceil(totalCommits / COMPARE_PAGE_SIZE);
            const pages = await Promise.all(
                [lastPage - 1, lastPage].map((page) => (page === 1 ? firstPage : githubRequest(compareUrl(page))))
            );
            commits = pages.flatMap((page) => page.commits || []);
        }

        const recent = commits.slice(-(TIMELINE_MAX_NODES - 1));
        headCommit = recent.length > 0 ? String(recent[recent.length - 1].sha).toLowerCase() : null;
        nodes = [firstPage.merge_base_commit, ...recent].map(toTimelineNode);
    } else {
        nodes = [{ commit: baseCommit, message: null, date: null }];
    }

    // 保证 Release 与 main 最新提交一定在时间线上
    [releaseCommit, headCommit].forEach((commit) => {
        if (commit && !nodes.some((node) => isSameCommit(node.commit, commit))) {
            nodes.push({ commit, message: null, date: null });
        }
    });

    // 内置版本到 main 共 totalCommits + 1 个提交，未展示的即为折叠数
    const hiddenCount = Math.max(0, totalCommits + 1 - nodes.length);

    const value = { nodes, hiddenCount };
    timelineCache = { key: cacheKey, value, expiresAt: Date.now() + LATEST_CACHE_TTL_MS };
    return value;
}

/** 读取内置版本所在日期的缓存（内存优先，其次磁盘）；commit 不匹配时视为无缓存 */
async function readBundledDayCache(bundledCommit) {
    if (!bundledDayCache) {
        try {
            bundledDayCache = JSON.parse(await fsp.readFile(BUNDLED_DAY_CACHE_FILE, 'utf8'));
        } catch {
            bundledDayCache = null;
            return null;
        }
    }

    const cache = bundledDayCache;
    return cache && isSameCommit(cache.commit, bundledCommit) && Array.isArray(cache.nodes) && cache.nodes.length > 0
        ? cache.nodes
        : null;
}

/** 拉取内置 commit 所在日期（前后 24 小时）的 main 提交，旧 → 新；优先用 feed，不够再调 API */
async function fetchBundledDayNodes(bundledCommit) {
    const feed = await web.getMainFeed().catch(() => null);
    const feedIndex = feed ? indexInFeed(feed, bundledCommit) : -1;
    if (feedIndex >= 0 && feed[feedIndex].date) {
        const center = Date.parse(feed[feedIndex].date);
        const start = center - BUNDLED_DAY_WINDOW_MS;
        const end = center + BUNDLED_DAY_WINDOW_MS;
        const oldest = Date.parse(feed[feed.length - 1].date);
        // feed 最旧一条早于窗口起点，说明窗口内的提交已完整包含
        if (Number.isFinite(center) && oldest <= start) {
            return feed
                .filter((entry) => {
                    const time = Date.parse(entry.date);
                    return time >= start && time <= end;
                })
                .reverse();
        }
    }

    const detail = toTimelineNode(await githubRequest(`/commits/${bundledCommit}`));
    const center = Date.parse(detail.date);
    if (!Number.isFinite(center)) {
        throw new IpatoolCoreError('IPATOOL_CORE_GITHUB_UNAVAILABLE', '无法获取内置版本的提交时间');
    }

    const toIso = (time) => new Date(time).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const since = toIso(center - BUNDLED_DAY_WINDOW_MS);
    const until = toIso(center + BUNDLED_DAY_WINDOW_MS);
    const list = await githubRequest(`/commits?sha=main&since=${since}&until=${until}&per_page=100`);
    const nodes = (Array.isArray(list) ? list : []).map(toTimelineNode).reverse();

    // 内置版本不在 main 上（自行构建的分支）时，至少保留它自身
    if (!nodes.some((node) => isSameCommit(node.commit, detail.commit))) {
        nodes.unshift(detail);
    }
    return nodes;
}

/** 确保已缓存内置版本所在日期的提交；失败不影响主流程，短时间内不重复尝试 */
async function ensureBundledDayCache(bundledCommit) {
    if (await readBundledDayCache(bundledCommit)) {
        return;
    }
    if (Date.now() < bundledDayRetryAt) {
        return;
    }

    try {
        const nodes = await fetchBundledDayNodes(bundledCommit);
        bundledDayCache = { commit: bundledCommit, cachedAt: new Date().toISOString(), nodes };

        await fsp.mkdir(path.dirname(BUNDLED_DAY_CACHE_FILE), { recursive: true });
        const tmpFile = `${BUNDLED_DAY_CACHE_FILE}.tmp`;
        await fsp.writeFile(tmpFile, JSON.stringify(bundledDayCache));
        await fsp.rename(tmpFile, BUNDLED_DAY_CACHE_FILE);
    } catch (error) {
        bundledDayRetryAt = Date.now() + BUNDLED_DAY_RETRY_MS;
        console.warn('缓存 ipatool 内置版本所在日期的提交失败:', error.message);
    }
}

/** 组装时间线：最新在上，镜像内置在最下 */
async function buildTimeline(current, latest, bundledCommit, refresh) {
    if (!bundledCommit || !latest?.commit) {
        return null;
    }

    let nodes;
    let hiddenCount = 0;
    let partial = false;
    try {
        ({ nodes, hiddenCount } = await fetchTimelineNodes(bundledCommit, latest.commit, refresh));
        // 此时 GitHub 可用，顺便缓存内置版本所在日期的提交，供限流时兜底
        await ensureBundledDayCache(bundledCommit);
    } catch (error) {
        // 获取中间提交失败（如 GitHub API 限流）时降级：内置版本所在日期的缓存 + 最新发布
        console.warn('获取 ipatool 提交历史失败，降级展示:', error.message);
        const feed = await web.getMainFeed().catch(() => null);
        const releaseNode = feed?.find((entry) => isSameCommit(entry.commit, latest.commit))
            || { commit: latest.commit, message: null, date: null };
        const cachedNodes = await readBundledDayCache(bundledCommit);
        nodes = cachedNodes ? [...cachedNodes] : [{ commit: bundledCommit, message: null, date: null }];
        if (!nodes.some((node) => isSameCommit(node.commit, latest.commit))) {
            nodes.push(releaseNode);
            partial = true;
        }
    }

    return {
        hiddenCount,
        partial,
        items: nodes.map((node) => ({
            ...node,
            ...formatCommit(node.commit),
            isBundled: isSameCommit(node.commit, bundledCommit),
            isCurrent: isSameCommit(node.commit, current.commit),
            isLatestRelease: isSameCommit(node.commit, latest.commit),
            tag: isSameCommit(node.commit, latest.commit) ? latest.tag : null,
        })).reverse(),
    };
}

/**
 * 内核状态：当前版本始终返回；GitHub 不可用时 latest 为 null
 * @param {{ refresh?: boolean, timeline?: boolean }} options
 */
async function getIpatoolCoreStatus({ refresh = false, timeline = false } = {}) {
    if (refresh) {
        web.clearWebCache();
    }

    const current = await describeCurrent();
    // 镜像内置版本对应的 commit（开发版从版本号解析，正式版按 tag 解析）
    const bundledCommit = await commitFromVersion(bundledVersion).catch(() => null);
    let latest = null;
    let updateAvailable = false;
    let checkError = null;
    let timelineData = null;

    try {
        latest = await fetchLatestRelease(refresh);
        updateAvailable = Boolean(getReleaseAssetSuffix()) && await isReleaseNewer(current, latest);
        if (timeline) {
            timelineData = await buildTimeline(current, latest, bundledCommit || current.commit, refresh).catch((error) => {
                console.warn('获取 ipatool 提交时间线失败:', error.message);
                return null;
            });
        }
    } catch (error) {
        checkError = error.errorCode || 'IPATOOL_CORE_GITHUB_UNAVAILABLE';
        console.warn('检测 ipatool 最新版本失败:', error.message);
    }

    return {
        current: {
            version: current.version,
            displayVersion: toDisplayVersion(current.version),
            sourceBuild: isSourceBuild(current.version),
            source: current.source,
            ...formatCommit(current.commit),
        },
        latest: latest
            ? {
                version: latest.version,
                tag: latest.tag,
                publishedAt: latest.publishedAt,
                url: latest.url,
                ...formatCommit(latest.commit),
            }
            : null,
        bundled: {
            version: bundledVersion,
            displayVersion: toDisplayVersion(bundledVersion),
            sourceBuild: isSourceBuild(bundledVersion),
            ...formatCommit(bundledCommit),
        },
        updateAvailable,
        timeline: timelineData,
        canRestore: Boolean(runtimeState),
        busy: Boolean(pendingOperation),
        checkError,
    };
}

function resolveRuntimeBinary(relativePath) {
    const resolved = path.resolve(RUNTIME_DIR, String(relativePath || ''));
    if (!resolved.startsWith(`${RUNTIME_DIR}${path.sep}`)) {
        return null;
    }
    return resolved;
}

async function readRuntimeState() {
    try {
        const state = JSON.parse(await fsp.readFile(STATE_FILE, 'utf8'));
        return state && typeof state === 'object' ? state : null;
    } catch {
        return null;
    }
}

async function writeRuntimeState(state) {
    const tmpFile = `${STATE_FILE}.${process.pid}.tmp`;
    await fsp.writeFile(tmpFile, JSON.stringify(state, null, 2));
    await fsp.rename(tmpFile, STATE_FILE);
}

/** 清理不再使用的热更新目录；运行中的下载进程已持有旧文件句柄，删除不影响其完成 */
async function pruneRuntimeDir(keepDirName = null) {
    let entries = [];
    try {
        entries = await fsp.readdir(RUNTIME_DIR, { withFileTypes: true });
    } catch {
        return;
    }
    await Promise.all(entries
        .filter((entry) => entry.isDirectory() && entry.name !== keepDirName)
        .map((entry) => fsp.rm(path.join(RUNTIME_DIR, entry.name), { recursive: true, force: true })));
}

/**
 * @param {string} url
 * @param {string} filePath
 * @param {(received: number, total: number | null) => void} [onProgress]
 */
async function downloadToFile(url, filePath, onProgress) {
    let response;
    try {
        response = await fetch(url, {
            headers: { 'User-Agent': 'ipa-harbor' },
            redirect: 'follow',
            signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
        });
    } catch (error) {
        throw new IpatoolCoreError('IPATOOL_CORE_DOWNLOAD_FAILED', `下载失败: ${error.message}`);
    }
    if (!response.ok || !response.body) {
        throw new IpatoolCoreError('IPATOOL_CORE_DOWNLOAD_FAILED', `下载失败 (${response.status}): ${url}`);
    }

    const total = Number(response.headers.get('content-length')) || null;
    let received = 0;
    let lastEmitAt = 0;
    let lastPercent = -1;

    const hash = crypto.createHash('sha256');
    const hashStream = new Transform({
        transform(chunk, _encoding, callback) {
            hash.update(chunk);
            received += chunk.length;

            // 按整数百分比或每 250ms 节流，避免高频推送
            const percent = total ? Math.floor((received / total) * 100) : -1;
            const now = Date.now();
            if (onProgress && (percent !== lastPercent || now - lastEmitAt >= 250)) {
                lastPercent = percent;
                lastEmitAt = now;
                onProgress(received, total);
            }
            callback(null, chunk);
        },
    });

    try {
        await pipeline(Readable.fromWeb(response.body), hashStream, fs.createWriteStream(filePath));
    } catch (error) {
        throw new IpatoolCoreError('IPATOOL_CORE_DOWNLOAD_FAILED', `下载中断: ${error.message}`);
    }
    return hash.digest('hex');
}

async function fetchExpectedSha256(url) {
    try {
        const response = await fetch(url, {
            headers: { 'User-Agent': 'ipa-harbor' },
            redirect: 'follow',
            signal: AbortSignal.timeout(GITHUB_API_TIMEOUT_MS),
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const match = (await response.text()).match(/\b[0-9a-f]{64}\b/i);
        if (!match) {
            throw new Error('校验文件格式异常');
        }
        return match[0].toLowerCase();
    } catch (error) {
        throw new IpatoolCoreError('IPATOOL_CORE_DOWNLOAD_FAILED', `获取校验值失败: ${error.message}`);
    }
}

async function findExtractedBinary(dir) {
    const entries = await fsp.readdir(dir, { recursive: true, withFileTypes: true });
    const match = entries.find((entry) => entry.isFile() && entry.name.startsWith('ipatool'));
    return match ? path.join(match.parentPath || match.path, match.name) : null;
}

async function verifyBinary(binPath) {
    try {
        return await readIpatoolVersion(binPath);
    } catch (error) {
        throw new IpatoolCoreError('IPATOOL_CORE_VERIFY_FAILED', `新版本无法运行: ${error.message}`);
    }
}

/** 串行执行更新/恢复，完成后返回最新状态 */
async function runExclusive(task) {
    if (pendingOperation) {
        throw new IpatoolCoreError('IPATOOL_CORE_BUSY', 'ipatool 正在更新中');
    }
    pendingOperation = task();
    try {
        await pendingOperation;
    } finally {
        pendingOperation = null;
    }
    return getIpatoolCoreStatus({ timeline: true });
}

/**
 * 下载最新 Release：临时目录下载 → sha256 校验 → 解压试运行 → 拷入 data 卷 → 切换指向
 */
function installLatestRelease() {
    return runExclusive(async () => {
        const suffix = getReleaseAssetSuffix();
        if (!suffix) {
            throw new IpatoolCoreError('IPATOOL_CORE_UNSUPPORTED_PLATFORM', `不支持的平台: ${process.platform}/${process.arch}`);
        }

        web.clearWebCache();
        const latest = await fetchLatestRelease(true);
        const current = await describeCurrent();
        if (!(await isReleaseNewer(current, latest))) {
            throw new IpatoolCoreError('IPATOOL_CORE_ALREADY_LATEST', '当前已是最新版本');
        }

        const { asset, checksumAsset } = resolveReleaseAssets(latest, suffix);
        if (!asset || !checksumAsset) {
            throw new IpatoolCoreError('IPATOOL_CORE_ASSET_NOT_FOUND', `Release ${latest.tag} 缺少 *${suffix} 或其校验文件`);
        }

        const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ipa-harbor-ipatool-'));
        try {
            console.log(`开始更新 ipatool: ${current.version || 'unknown'} -> ${latest.tag} (${asset.name})`);

            emitProgress({ phase: 'preparing' });
            const expectedSha256 = await fetchExpectedSha256(checksumAsset.url);
            const archivePath = path.join(tmpDir, asset.name);
            const actualSha256 = await downloadToFile(asset.url, archivePath, (received, total) => {
                emitProgress({
                    phase: 'downloading',
                    received,
                    total,
                    percent: total ? Math.min(100, Math.floor((received / total) * 100)) : null,
                });
            });
            emitProgress({ phase: 'verifying' });
            if (actualSha256 !== expectedSha256) {
                throw new IpatoolCoreError('IPATOOL_CORE_CHECKSUM_MISMATCH', `sha256 不匹配: ${actualSha256} != ${expectedSha256}`);
            }

            const extractDir = path.join(tmpDir, 'extract');
            await fsp.mkdir(extractDir);
            try {
                await execFileAsync('tar', ['-xzf', archivePath, '-C', extractDir], { timeout: 60000 });
            } catch (error) {
                throw new IpatoolCoreError('IPATOOL_CORE_VERIFY_FAILED', `解压失败: ${error.message}`);
            }

            const extractedBinary = await findExtractedBinary(extractDir);
            if (!extractedBinary) {
                throw new IpatoolCoreError('IPATOOL_CORE_VERIFY_FAILED', '压缩包内未找到 ipatool');
            }
            await fsp.chmod(extractedBinary, 0o755);
            await verifyBinary(extractedBinary);

            emitProgress({ phase: 'installing' });
            // 同目录 rename 保证原子替换；最终位置再试运行一次，排除 noexec 挂载等问题
            const targetDir = path.join(RUNTIME_DIR, latest.tag);
            const targetBinary = path.join(targetDir, 'ipatool');
            await fsp.mkdir(targetDir, { recursive: true });
            await fsp.copyFile(extractedBinary, `${targetBinary}.partial`);
            await fsp.chmod(`${targetBinary}.partial`, 0o755);
            await fsp.rename(`${targetBinary}.partial`, targetBinary);
            const installedVersion = await verifyBinary(targetBinary);

            const state = {
                version: installedVersion,
                tag: latest.tag,
                commit: latest.commit,
                binary: path.relative(RUNTIME_DIR, targetBinary),
                installedAt: new Date().toISOString(),
            };
            await writeRuntimeState(state);

            runtimeState = state;
            setIpatoolPath(targetBinary);
            await probeIpatoolVersion();
            await pruneRuntimeDir(latest.tag);

            console.log(`ipatool 已切换至 ${installedVersion}: ${targetBinary}`);
        } finally {
            await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
        }
    });
}

/** 切回镜像内置版本并清理热更新文件 */
function restoreBundledIpatool() {
    return runExclusive(async () => {
        setIpatoolPath(BUNDLED_IPATOOL_PATH);
        runtimeState = null;
        await fsp.rm(STATE_FILE, { force: true });
        await pruneRuntimeDir();
        await probeIpatoolVersion();
        console.log('ipatool 已恢复为内置版本');
    });
}

/**
 * 启动时恢复热更新指向；镜像内置版本已不低于热更新版本（如镜像已升级）时回到内置版本
 */
async function initIpatoolCore() {
    bundledVersion = await readIpatoolVersion(BUNDLED_IPATOOL_PATH).catch(() => null);
    const state = await readRuntimeState();
    if (state) {
        const runtimeBinary = resolveRuntimeBinary(state.binary);
        const runtimeVersion = runtimeBinary
            ? await readIpatoolVersion(runtimeBinary).catch(() => null)
            : null;

        if (runtimeVersion && (!bundledVersion || compareIpatoolVersion(runtimeVersion, bundledVersion) > 0)) {
            runtimeState = { ...state, version: runtimeVersion };
            setIpatoolPath(runtimeBinary);
        } else {
            await fsp.rm(STATE_FILE, { force: true }).catch(() => {});
        }
    }

    // 同时清理中断安装遗留的目录
    await pruneRuntimeDir(runtimeState ? path.dirname(runtimeState.binary) : null);

    return probeIpatoolVersion();
}

module.exports = {
    IPATOOL_GITHUB_URL,
    IpatoolCoreError,
    initIpatoolCore,
    getIpatoolCoreStatus,
    installLatestRelease,
    restoreBundledIpatool,
};
