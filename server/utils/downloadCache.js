const fsp = require('fs/promises');
const path = require('path');

const DATA_DIR = path.join(__dirname, '../data');

/**
 * ipatool 下载过程中产生的临时内容：
 * - <文件名>.ipa.tmp：未完成的下载文件
 * - <文件名>.ipa.tmp.ipatool-parts/：分片下载缓存目录
 * 已完成的 .ipa / .json 不属于缓存。
 */
const DOWNLOAD_CACHE_PATTERN = /(\.tmp|\.ipatool-parts)$/;

/** 递归统计文件或目录占用大小 */
async function getEntrySize(entryPath) {
    const stats = await fsp.lstat(entryPath);
    if (!stats.isDirectory()) {
        return stats.size;
    }

    const children = await fsp.readdir(entryPath);
    const sizes = await Promise.all(
        children.map((child) => getEntrySize(path.join(entryPath, child)).catch(() => 0))
    );
    return sizes.reduce((sum, size) => sum + size, 0);
}

/** 列出 data 目录下的下载缓存条目（文件或目录） */
async function listDownloadCacheEntries() {
    let names;
    try {
        names = await fsp.readdir(DATA_DIR);
    } catch (error) {
        if (error.code === 'ENOENT') {
            return [];
        }
        throw error;
    }

    return names
        .filter((name) => DOWNLOAD_CACHE_PATTERN.test(name))
        .map((name) => path.join(DATA_DIR, name));
}

/** 下载缓存概况：条目数与总大小 */
async function getDownloadCacheInfo() {
    const entries = await listDownloadCacheEntries();
    const sizes = await Promise.all(entries.map((entry) => getEntrySize(entry).catch(() => 0)));

    return {
        count: entries.length,
        size: sizes.reduce((sum, size) => sum + size, 0),
    };
}

/** 删除全部下载缓存；调用前需确保没有正在写入缓存的下载进程 */
async function clearDownloadCache() {
    const entries = await listDownloadCacheEntries();
    let removedCount = 0;
    let freedSize = 0;

    for (const entry of entries) {
        const size = await getEntrySize(entry).catch(() => 0);
        await fsp.rm(entry, { recursive: true, force: true });
        removedCount += 1;
        freedSize += size;
        console.log(`删除下载缓存: ${path.basename(entry)}`);
    }

    return { removedCount, freedSize };
}

module.exports = {
    getDownloadCacheInfo,
    clearDownloadCache,
};
