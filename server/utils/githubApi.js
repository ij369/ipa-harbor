/** GitHub REST API 请求头；配置 GITHUB_TOKEN 时带上鉴权以提高限额 */
function buildGithubHeaders(accept = 'application/vnd.github+json') {
    const headers = {
        Accept: accept,
        'User-Agent': 'ipa-harbor',
        'X-GitHub-Api-Version': '2022-11-28',
    };
    if (process.env.GITHUB_TOKEN) {
        headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }
    return headers;
}

/** 提交说明只取首行 */
function firstLine(message) {
    return String(message || '').split('\n')[0] || null;
}

/** GitHub commit 对象的提交时间（优先作者时间） */
function commitDate(commit) {
    return commit?.commit?.author?.date || commit?.commit?.committer?.date || null;
}

module.exports = { buildGithubHeaders, firstLine, commitDate };
