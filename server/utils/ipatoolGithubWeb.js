/**
 * majd/ipatool 的版本信息，优先走 github.com 网页/Git 协议入口：
 * 这些入口不计入 api.github.com 匿名每小时 60 次的限额。
 * 失败时由调用方退回 GitHub API。
 */

const WEB_BASE = 'https://github.com/majd/ipatool';
const REQUEST_TIMEOUT_MS = 15000;
const CACHE_TTL_MS = 10 * 60 * 1000;

const RELEASE_TAG_REDIRECT_PATTERN = /\/releases\/tag\/(v?\d+\.\d+\.\d+)$/;

const cache = new Map();

async function cached(key, loader) {
    const hit = cache.get(key);
    if (hit && hit.expiresAt > Date.now()) {
        return hit.value;
    }
    const value = await loader();
    cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
    return value;
}

/** 清空缓存，下次读取重新请求（用户手动重新检测时使用） */
function clearWebCache() {
    cache.clear();
}

function webFetch(url, options = {}) {
    return fetch(url, {
        headers: { 'User-Agent': 'ipa-harbor' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        ...options,
    });
}

/**
 * 最新 Release 的 tag：HEAD /releases/latest 的 302 跳转目标
 * @returns {Promise<string>} 如 v2.8.2
 */
function fetchLatestReleaseTag() {
    return cached('latest-tag', async () => {
        const response = await webFetch(`${WEB_BASE}/releases/latest`, { method: 'HEAD', redirect: 'manual' });
        const location = response.headers.get('location') || '';
        const tag = location.match(RELEASE_TAG_REDIRECT_PATTERN)?.[1];
        if (!tag) {
            throw new Error(`无法从跳转地址解析 Release tag (${response.status})`);
        }
        return tag;
    });
}

/**
 * 仓库引用：main 的 commit 与每个 tag 对应的 commit（Git smart HTTP，一次请求）
 * @returns {Promise<{ main: string | null, tags: Map<string, string> }>}
 */
function getGitRefs() {
    return cached('git-refs', async () => {
        const response = await webFetch(`${WEB_BASE}.git/info/refs?service=git-upload-pack`);
        if (!response.ok) {
            throw new Error(`读取仓库引用失败 (${response.status})`);
        }

        const text = await response.text();
        let main = null;
        const tags = new Map();
        // 每行形如 "<4位长度><40位sha> <ref>"，首行 ref 后跟 \0 与能力列表
        const linePattern = /([0-9a-f]{40}) refs\/(heads\/main|tags\/[^\s\0^]+)(\^\{\})?/g;
        for (const [, sha, ref, peeled] of text.matchAll(linePattern)) {
            if (ref === 'heads/main') {
                main = sha;
            } else if (peeled || !tags.has(ref.slice('tags/'.length))) {
                // 带标注的 tag 以 ^{} 指向的 commit 为准
                tags.set(ref.slice('tags/'.length), sha);
            }
        }

        if (!main) {
            throw new Error('仓库引用格式异常');
        }
        return { main, tags };
    });
}

function decodeXmlEntities(text) {
    return text
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&amp;/g, '&');
}

/**
 * main 分支最近 20 个提交（新 → 旧）。feed 不支持翻页。
 * @returns {Promise<Array<{ commit: string, message: string | null, date: string | null }>>}
 */
function getMainFeed() {
    return cached('main-feed', async () => {
        const response = await webFetch(`${WEB_BASE}/commits/main.atom`);
        if (!response.ok) {
            throw new Error(`读取提交列表失败 (${response.status})`);
        }

        const xml = await response.text();
        const entries = xml.split('<entry>').slice(1).map((chunk) => {
            const commit = chunk.match(/Grit::Commit\/([0-9a-f]{40})/)?.[1];
            const title = chunk.match(/<title>([\s\S]*?)<\/title>/)?.[1];
            const date = chunk.match(/<updated>([^<]+)<\/updated>/)?.[1];
            return commit
                ? {
                    commit,
                    message: title ? decodeXmlEntities(title.trim()) || null : null,
                    date: date || null,
                }
                : null;
        }).filter(Boolean);

        if (entries.length === 0) {
            throw new Error('提交列表格式异常');
        }
        return entries;
    });
}

module.exports = {
    clearWebCache,
    fetchLatestReleaseTag,
    getGitRefs,
    getMainFeed,
};
