const { getAppVersion } = require('../../utils/version');
const {
    fetchDockerHubTags,
    getLatestReleaseTag,
    compareSemver,
    getTagPublishedAt,
} = require('../../utils/dockerHub');
const { buildGithubHeaders, firstLine, commitDate } = require('../../utils/githubApi');
const { sendSuccess, sendError } = require('../../utils/apiResponse');

const HARBOR_REPO = 'ij369/ipa-harbor';
const HARBOR_GITHUB_URL = `https://github.com/${HARBOR_REPO}`;
const IPATOOL_GITHUB_URL = 'https://github.com/majd/ipatool';
const DOCKER_HUB_URL = 'https://hub.docker.com/r/uuphy/ipa-harbor/tags';

const HARBOR_COMMITS_PER_PAGE = 30;
const CACHE_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15000;

/** @type {Map<string, { value: object, expiresAt: number }>} */
const cache = new Map();

/**
 * 获取 main 分支自 since 起的提交（新 → 旧）。
 * 镜像没有对应的 Git tag，因此以镜像发布时间作为分界。
 * @param {string} since - ISO 时间
 * @param {boolean} forceRefresh
 * @returns {Promise<{ commits: Array<{ commit: string, shortCommit: string, commitUrl: string, message: string | null, date: string | null }>, truncated: boolean }>}
 */
async function fetchHarborCommitsSince(since, forceRefresh = false) {
    const cached = cache.get(since);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
        return cached.value;
    }

    const url = `https://api.github.com/repos/${HARBOR_REPO}/commits?sha=main&since=${encodeURIComponent(since)}&per_page=${HARBOR_COMMITS_PER_PAGE}`;
    const response = await fetch(url, {
        headers: buildGithubHeaders(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
        throw new Error(`GitHub 请求失败 (${response.status})`);
    }

    const payload = await response.json();
    if (!Array.isArray(payload)) {
        throw new Error('GitHub 响应格式异常');
    }

    const value = {
        commits: payload.map((item) => ({
            commit: item.sha,
            shortCommit: String(item.sha).slice(0, 7),
            commitUrl: item.html_url,
            message: firstLine(item.commit?.message),
            date: commitDate(item),
        })),
        truncated: payload.length >= HARBOR_COMMITS_PER_PAGE,
    };
    cache.set(since, { value, expiresAt: Date.now() + CACHE_TTL_MS });
    return value;
}

/**
 * 检查 ipa-harbor 是否有新版本
 */
async function checkUpdateHandler(req, res) {
    try {
        const currentVersion = getAppVersion();
        const tags = await fetchDockerHubTags();
        const latestVersion = getLatestReleaseTag(tags);

        if (!latestVersion) {
            return sendError(res, 502, {
                message: '未能从 Docker Hub 获取有效版本号',
                errorMessageCode: 'ADMIN_CHECK_UPDATE_VERSION_UNAVAILABLE',
                error: '无法从 Docker Hub 获取版本号',
                errorCode: 'ADMIN_CHECK_UPDATE_DOCKER_HUB_FAILED',
            });
        }

        const compareResult = compareSemver(latestVersion, currentVersion);
        const isLatest = compareResult <= 0;

        const currentPublishedAt = getTagPublishedAt(tags, currentVersion);
        const latestPublishedAt = getTagPublishedAt(tags, latestVersion);

        // 有更新时附带：当前镜像发布以来的 GitHub 提交（获取失败不影响版本检测结果）
        let commits = null;
        if (!isLatest && currentPublishedAt) {
            commits = await fetchHarborCommitsSince(currentPublishedAt, req.query.refresh === '1')
                .catch((error) => {
                    console.warn('获取 ipa-harbor 提交历史失败:', error.message);
                    return null;
                });
        }

        return sendSuccess(res, {
            errorMessageCode: 'ADMIN_CHECK_UPDATE_SUCCESS',
            data: {
                currentVersion,
                latestVersion,
                isLatest,
                currentPublishedAt,
                latestPublishedAt,
                commits,
                harborGithubUrl: HARBOR_GITHUB_URL,
                ipatoolGithubUrl: IPATOOL_GITHUB_URL,
                dockerHubUrl: DOCKER_HUB_URL,
            },
        });
    } catch (error) {
        console.error('检查更新失败:', error);
        return sendError(res, 500, {
            message: '检查更新失败',
            errorMessageCode: 'ADMIN_CHECK_UPDATE_FAILED',
            error: error.message,
            errorCode: 'ADMIN_CHECK_UPDATE_ERROR_DETAIL',
        });
    }
}

module.exports = checkUpdateHandler;
