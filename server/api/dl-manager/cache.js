const { getTaskManager } = require('./taskManager');
const { getDownloadCacheInfo, clearDownloadCache } = require('../../utils/downloadCache');
const { sendSuccess, sendError } = require('../../utils/apiResponse');

/**
 * 获取下载缓存概况（条目数、占用大小、进行中的下载任务数）
 */
async function cacheInfoHandler(req, res) {
    try {
        const info = await getDownloadCacheInfo();

        return sendSuccess(res, {
            message: '获取下载缓存成功',
            errorMessageCode: 'DL_CACHE_INFO_SUCCESS',
            data: {
                ...info,
                activeTaskCount: getTaskManager().getActiveTaskCount(),
            },
        });
    } catch (error) {
        console.error('获取下载缓存错误:', error);
        return sendError(res, 500, {
            message: '获取下载缓存失败',
            errorMessageCode: 'DL_CACHE_INFO_FAILED',
            error: error.message,
            errorCode: 'DL_CACHE_ERROR_DETAIL',
        });
    }
}

/**
 * 清理下载缓存：先取消所有进行中的下载任务，再删除缓存
 */
async function cacheClearHandler(req, res) {
    try {
        const result = await getTaskManager().clearDownloadCache();

        return sendSuccess(res, {
            message: '下载缓存已清理',
            errorMessageCode: 'DL_CACHE_CLEAR_SUCCESS',
            data: result,
        });
    } catch (error) {
        console.error('清理下载缓存错误:', error);
        return sendError(res, 500, {
            message: '清理下载缓存失败',
            errorMessageCode: 'DL_CACHE_CLEAR_FAILED',
            error: error.message,
            errorCode: 'DL_CACHE_ERROR_DETAIL',
        });
    }
}

module.exports = { cacheInfoHandler, cacheClearHandler };
